import { CFG } from './config.js';
import { clamp, len, norm, rotToward, segCircle } from './math.js';
import { resetDrive } from './locomotion.js';
import { closePortal } from './portal.js';
import { completeRunEncounter } from './run.js';
import { createSupportShield, supportShieldReady, activateSupportShield, stepSupportShield, supportShieldContact } from './support-shield.js';
import { objectiveComplete, updateRelayTask } from './objectives.js';
import { canLoadSentry } from './rig.js';
import { stepEncounterDirector, encounterReserveEmpty, closeEncounterDirector } from './encounter-director.js';

// Authored operation timings are simulation seconds. No DOM, timers or local
// clocks participate, so pausing and reconnecting preserve the exact state.
export const OPERATION_TUNING=Object.freeze({
  vehicleSpeed:3.4,vehicleTurnRate:Math.PI*.75,vehicleAccelerationTime:.22,vehicleBrakeTime:.26,
  settleTime:.15,unloadTime:.8,unloadMoveTime:.56,unloadLowerAt:.48,
  boardTime:.75,boardLiftTime:.24,boardSpeed:4.6,boardTurnRate:Math.PI*2,expediteRate:4
});

function operationEase(q){q=clamp(q,0,1);return q*q*(3-2*q);}
function operationRidePoint(core,seat){
  const side=seat===0?-.55:.55;
  return {x:core.x-core.dz*side+core.dx*.10,z:core.z+core.dx*side+core.dz*.10};
}
function operationRememberPose(entity){entity.px=entity.x;entity.pz=entity.z;entity.pdx=entity.dx;entity.pdz=entity.dz;}
function operationSetHeroPose(h,p,heading){
  operationRememberPose(h);h.x=p.x;h.z=p.z;h.dx=heading.dx;h.dz=heading.dz;
  h.vx=h.vz=h.moveMag=0;resetDrive(h.drive);
}
function operationFacing(from,to,m){
  const a=Math.atan2(from.dz,from.dx),b=Math.atan2(to.dz,to.dx);
  const angle=a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*m;
  return {dx:Math.cos(angle),dz:Math.sin(angle)};
}
function operationBoardDuration(core,from){
  let distance=0,angle=0;
  for(let seat=0;seat<from.length;seat++){
    const a=from[seat],b=operationRidePoint(core,seat);
    distance=Math.max(distance,len(b.x-a.x,b.z-a.z));
    angle=Math.max(angle,Math.acos(clamp(a.dx*core.dx+a.dz*core.dz,-1,1)));
  }
  // Smoothstep's maximum derivative is 1.5. Longer starts therefore get more
  // time, rather than pulling a robot from the far edge of its pad too fast.
  return Math.max(OPERATION_TUNING.boardTime,
    OPERATION_TUNING.boardLiftTime+distance*1.5/Math.min(OPERATION_TUNING.boardSpeed,CFG.hero.speed),
    angle*1.5/OPERATION_TUNING.boardTurnRate);
}
function operationBoardSlideDelays(core,from,duration){
  return from.map((a,seat)=>{
    const b=operationRidePoint(core,seat),radius=core.radius+CFG.hero.radius+.02;
    const entry=segCircle(a.x,a.z,b.x-a.x,b.z-a.z,0,core.x,core.z,radius);
    if(entry===null||entry>=1)return 0;
    // Invert smoothstep at the hull crossing. Approach while rising whenever
    // the deck height will be reached in time; starts beside the hull wait.
    const q=.5-Math.sin(Math.asin(clamp(1-2*entry,-1,1))/3),lift=OPERATION_TUNING.boardLiftTime;
    return clamp((lift-q*duration)/(1-q),0,lift);
  });
}
function operationSetPhase(sim,phase){
  const op=sim.operation;if(op.phase===phase)return false;
  const previous=op.phase;op.phase=phase;op.revision++;op.elapsed=0;op.inputArmed=[false,false];
  sim.ev({t:'operationPhase',previous,phase,revision:op.revision});return true;
}
export function createOperation(sim){
  const anchors=sim.getLevel().operation,entry=anchors.entryPath[0],dock=anchors.dock;
  const op={phase:'arriving',revision:0,elapsed:0,workElapsed:0,progress:0,
    boarded:[false,false],cargoSecured:false,nextSquad:0,announcedCount:0,
    spawnsClosed:false,expedited:false,inputArmed:[false,false],
    pathIndex:1,arrivalDocked:false,arrivalAligned:false,settleElapsed:0,unloadElapsed:0,boardingElapsed:0,
    boardingFrom:null,boardingDuration:OPERATION_TUNING.boardTime,boardingSlideDelays:[0,0],rideMix:1,pRideMix:1,
    transportStage:'approach',driveSegment:null,vehicleSpeed:0,vehicleDistance:0,pVehicleDistance:0,startKills:sim.stats.kills,
    shield:createSupportShield(dock)};
  const first=anchors.entryPath[1]??dock,n=norm(first.x-entry.x,first.z-entry.z);
  // A zero component is a valid horizontal or vertical heading. Fall back
  // only when the whole first path segment has no direction.
  const heading=len(n.x,n.z)>0?n:norm(dock.dx,dock.dz);
  Object.assign(sim.core,{x:entry.x,z:entry.z,px:entry.x,pz:entry.z,
    dx:heading.x,dz:heading.z,pdx:heading.x,pdz:heading.z});
  for(const h of sim.heroes){const p=operationRidePoint(sim.core,h.id);operationSetHeroPose(h,p,sim.core);h.px=h.x;h.pz=h.z;}
  return op;
}
export function getOperationControlPolicy(sim){
  const none={move:false,aim:false,combat:false,interact:false,support:false};
  if(sim.phase!=='combat')return none;
  const phase=sim.operation?.phase;
  if(!phase)return {move:true,aim:true,combat:true,interact:false,support:false};
  if(phase==='setup')return {move:true,aim:true,combat:false,interact:true,support:false};
  if(phase==='working'||phase==='boarding')return {move:true,aim:true,combat:true,interact:true,support:true};
  return none;
}
function operationInPad(sim,seat){
  const h=sim.heroes[seat],pad=sim.getLevel().operation.boarding[seat];
  return !!h&&!h.downed&&h.stun<=0&&len(h.x-pad.x,h.z-pad.z)<=pad.radius+1e-8;
}
export function getOperationAction(sim,seat,edgeAccepted=false){
  const out={canInteract:false,interaction:null,reason:'',canSupport:false,supportReason:''};
  const op=sim.operation,h=sim.heroes[seat];
  if(!op||!h||sim.phase!=='combat')return out;
  if(h.downed){out.reason=out.supportReason='Нужен ремонт.';return out;}
  const anchors=sim.getLevel().operation,atConsole=len(h.x-anchors.console.x,h.z-anchors.console.z)<=anchors.console.radius+1e-8;
  if(op.phase==='setup'){
    out.interaction='start';out.canInteract=atConsole&&h.stun<=0;
    if(!out.canInteract)out.reason='Подойдите к пульту сборщика.';
  }else if(op.phase==='working'){
    const relay=op.task?.relays?.[seat];
    if(relay&&!relay.active&&len(h.x-relay.x,h.z-relay.z)<=relay.radius+1e-8){
      out.interaction='relay';out.canInteract=h.stun<=0;
    }else if(canLoadSentry(sim,seat)){out.interaction='sentry';out.canInteract=true;}
  }else if(op.phase==='boarding'){
    out.interaction=op.boarded[seat]?'unboard':'board';out.canInteract=operationInPad(sim,seat);
    if(!out.canInteract)out.reason='Встаньте на свою посадочную метку.';
  }
  if(op.phase==='working'||op.phase==='boarding'){
    out.canSupport=h.stun<=0&&supportShieldReady(op.shield);
    out.supportReason=h.stun>0?'Робот оглушён.':op.shield.t>0?'Общий щит уже работает.':op.shield.cooldown>0?'Общий щит восстанавливается.':'';
  }
  if(!edgeAccepted&&!op.inputArmed[seat]){
    if(out.canInteract||out.canSupport)out.reason='Отпустите кнопку перед следующим действием.';
    if(out.canSupport)out.supportReason=out.reason;
    out.canInteract=false;out.canSupport=false;
  }
  return out;
}
function operationTurnCore(core,dx,dz,dt){
  const angle=Math.acos(clamp(core.dx*dx+core.dz*dz,-1,1));
  const time=Math.min(dt,angle/OPERATION_TUNING.vehicleTurnRate);
  if(angle<=OPERATION_TUNING.vehicleTurnRate*dt+1e-9){core.dx=dx;core.dz=dz;return {done:true,time};}
  const d=rotToward(core.dx,core.dz,dx,dz,OPERATION_TUNING.vehicleTurnRate*dt);
  core.dx=d.x;core.dz=d.z;return {done:false,time};
}
function operationDriveSegment(core,target,index){
  const distance=len(target.x-core.x,target.z-core.z),a=OPERATION_TUNING.vehicleAccelerationTime,b=OPERATION_TUNING.vehicleBrakeTime;
  const speed=Math.min(OPERATION_TUNING.vehicleSpeed,2*distance/(a+b));
  const cruise=Math.max(0,distance/speed-(a+b)*.5);
  return {index,x:core.x,z:core.z,dx:(target.x-core.x)/distance,dz:(target.z-core.z)/distance,
    distance,speed,acceleration:a,cruise,braking:b,duration:a+cruise+b,elapsed:0};
}
function operationDriveSample(segment,time){
  const a=segment.acceleration,c=segment.cruise,b=segment.braking,v=segment.speed;
  if(time<=a){
    const q=clamp(time/a,0,1);
    return {distance:v*a*(q*q*q-.5*q*q*q*q),speed:v*operationEase(q)};
  }
  if(time<=a+c)return {distance:v*(a*.5+time-a),speed:v};
  const q=clamp((time-a-c)/b,0,1);
  return {distance:Math.min(segment.distance,v*(a*.5+c+b*(q-q*q*q+.5*q*q*q*q))),speed:v*(1-operationEase(q))};
}
function operationMoveCore(sim,path,dt){
  const op=sim.operation,c=sim.core;operationRememberPose(c);
  let remaining=dt;
  while(op.pathIndex<path.length&&remaining>1e-10){
    const p=path[op.pathIndex],d=len(p.x-c.x,p.z-c.z);
    if(d<=1e-8){c.x=p.x;c.z=p.z;op.driveSegment=null;op.vehicleSpeed=0;op.pathIndex++;continue;}
    if(!op.driveSegment||op.driveSegment.index!==op.pathIndex){
      op.vehicleSpeed=0;
      const turn=operationTurnCore(c,(p.x-c.x)/d,(p.z-c.z)/d,remaining);remaining-=turn.time;
      if(!turn.done)break;
      op.driveSegment=operationDriveSegment(c,p,op.pathIndex);
    }
    const segment=op.driveSegment,used=Math.min(remaining,segment.duration-segment.elapsed);
    segment.elapsed=Math.min(segment.duration,segment.elapsed+used);remaining-=used;
    const sample=operationDriveSample(segment,segment.elapsed),x=segment.x+segment.dx*sample.distance,z=segment.z+segment.dz*sample.distance;
    op.vehicleDistance+=len(x-c.x,z-c.z);op.vehicleSpeed=sample.speed;c.x=x;c.z=z;
    if(segment.elapsed>=segment.duration-1e-9){c.x=p.x;c.z=p.z;op.vehicleSpeed=0;op.driveSegment=null;op.pathIndex++;}
    else break;
  }
  return op.pathIndex>=path.length;
}
export function stepOperationCinematic(sim,dt){
  const op=sim.operation;if(!op)return false;
  // Previous values belong to the same fixed simulation step as px/pz. The
  // network receiver replaces them with its last displayed values on receipt.
  op.pRideMix=op.rideMix;op.pVehicleDistance=op.vehicleDistance;
  const anchors=sim.getLevel().operation;
  if(op.phase==='arriving'){
    op.elapsed+=dt;
    if(!op.arrivalDocked){
      op.transportStage='approach';
      op.arrivalDocked=operationMoveCore(sim,anchors.entryPath,dt);
      for(const h of sim.heroes)operationSetHeroPose(h,operationRidePoint(sim.core,h.id),sim.core);
      return true;
    }
    if(!op.arrivalAligned){
      op.transportStage='align';
      operationRememberPose(sim.core);
      op.arrivalAligned=operationTurnCore(sim.core,anchors.dock.dx,anchors.dock.dz,dt).done;
      for(const h of sim.heroes)operationSetHeroPose(h,operationRidePoint(sim.core,h.id),sim.core);
      return true;
    }
    operationRememberPose(sim.core);
    if(op.settleElapsed<OPERATION_TUNING.settleTime){
      op.transportStage='settle';op.settleElapsed=Math.min(OPERATION_TUNING.settleTime,op.settleElapsed+dt);
      for(const h of sim.heroes)operationSetHeroPose(h,operationRidePoint(sim.core,h.id),sim.core);
      return true;
    }
    op.transportStage='unload';op.unloadElapsed=Math.min(OPERATION_TUNING.unloadTime,op.unloadElapsed+dt);
    const m=operationEase(op.unloadElapsed/OPERATION_TUNING.unloadMoveTime);
    // Clear the side of the hull at deck height, then lower to the normal hover
    // height. The pad is both the exit point and the player's return destination.
    op.rideMix=1-operationEase((op.unloadElapsed-OPERATION_TUNING.unloadLowerAt)/(OPERATION_TUNING.unloadTime-OPERATION_TUNING.unloadLowerAt));
    for(const h of sim.heroes){const a=operationRidePoint(sim.core,h.id),b=anchors.boarding[h.id];operationSetHeroPose(h,{x:a.x+(b.x-a.x)*m,z:a.z+(b.z-a.z)*m},sim.core);}
    if(op.unloadElapsed>=OPERATION_TUNING.unloadTime){op.rideMix=0;op.transportStage='idle';operationSetPhase(sim,'setup');}
    return true;
  }
  if(op.phase==='departing'){
    op.elapsed+=dt;
    if(op.boardingElapsed<op.boardingDuration){
      op.transportStage='board';operationRememberPose(sim.core);op.boardingElapsed=Math.min(op.boardingDuration,op.boardingElapsed+dt);
      const lift=OPERATION_TUNING.boardLiftTime;
      op.rideMix=operationEase(op.boardingElapsed/lift);
      const yaw=operationEase(op.boardingElapsed/op.boardingDuration);
      for(const h of sim.heroes){
        const a=op.boardingFrom[h.id],b=operationRidePoint(sim.core,h.id),delay=op.boardingSlideDelays[h.id];
        const m=operationEase((op.boardingElapsed-delay)/(op.boardingDuration-delay));
        operationSetHeroPose(h,{x:a.x+(b.x-a.x)*m,z:a.z+(b.z-a.z)*m},operationFacing(a,sim.core,yaw));
      }
      return true;
    }
    op.rideMix=1;op.transportStage='exit';
    const finished=operationMoveCore(sim,anchors.exitPath,dt);
    for(const h of sim.heroes)operationSetHeroPose(h,operationRidePoint(sim.core,h.id),sim.core);
    if(finished){op.transportStage='complete';operationSetPhase(sim,'complete');completeRunEncounter(sim);}
    return true;
  }
  return false;
}
// Edges are armed only after a neutral command in the current stage. A start
// press from either player cannot become a shield or boarding press on entry.
export function collectOperationEdges(sim,cmds){
  const op=sim.operation;if(!op)return [];
  return sim.heroes.map(h=>{
    const cmd=cmds?.[h.id]??{},interact=!!cmd.interactPressed,support=!!cmd.supportPressed;
    if(h.downed){op.inputArmed[h.id]=false;return null;}
    if(!interact&&!support){op.inputArmed[h.id]=true;return null;}
    if(!op.inputArmed[h.id])return null;
    op.inputArmed[h.id]=false;return {seat:h.id,interact,support};
  }).filter(Boolean);
}
export function startOperation(sim,portalHeld=[]){
  const op=sim.operation;if(op?.phase!=='setup')return false;
  operationSetPhase(sim,'working');op.startKills=sim.stats.kills;
  // Capture this mask before the setup combat filter clears catch/actionHeld.
  // An idle button needs no artificial neutral step before its first press.
  for(const h of sim.heroes)closePortal(h,!!portalHeld[h.id]);
  sim.ev({t:'operationStart',nodeId:sim.run.currentNodeId});return true;
}
export function applyOperationSupport(sim,edges,stage){
  if(stage!=='working'&&stage!=='boarding')return;
  for(const edge of edges){
    if(!edge.support||!getOperationAction(sim,edge.seat,true).canSupport)continue;
    activateSupportShield(sim,edge.seat);
  }
}
export function cargoReady(sim){
  const op=sim.operation;if(op?.phase!=='working'||sim.phase!=='combat')return false;
  op.progress=1;op.cargoSecured=true;op.spawnsClosed=true;op.boarded=[false,false];
  closeEncounterDirector(sim);
  // Deliberately retain shots, enemy bodies, portal energy and every velocity.
  operationSetPhase(sim,'boarding');
  if(sim.tutorial?.active){sim.tutorial.completed=true;sim.tutorial.safeRules=false;sim.tutorial.stage='done';}
  sim.ev({t:'cargoReady',nodeId:sim.run.currentNodeId});return true;
}
export function stepOperationWork(sim,dt){
  const op=sim.operation,def=sim.getEncounter();
  if(!op||op.phase!=='working'||def.objective.kind==='lesson'||sim.phase!=='combat')return;
  stepEncounterDirector(sim,dt);
  updateRelayTask(sim);
  const pendingIntro=def.actBattle&&(op.director?.reserve.some(entry=>entry.required)||sim.spawnQueue.some(entry=>entry.required&&!entry.done));
  const objective=def.objective,complete=objectiveComplete(sim)&&!pendingIntro;
  const empty=!sim.enemies.some(e=>!e.dead)&&sim.spawnQueue.length===0;
  if(op.task?.kind!=='launch'&&encounterReserveEmpty(sim)&&empty&&complete)op.expedited=true;
  op.workElapsed=Math.min(objective.duration,op.workElapsed+dt*(op.expedited?OPERATION_TUNING.expediteRate:1));
  if(op.task?.kind==='launch')updateRelayTask(sim);
  const ratio=objective.duration>0?clamp(op.workElapsed/objective.duration,0,1):1;
  const pendingLimit=sim.run?.act===1 ? .99 : .85;
  op.progress=complete?ratio:Math.min(pendingLimit,ratio);
  if(ratio>=1&&complete)cargoReady(sim);
}
export function applyOperationInteractions(sim,edges,stage,portalHeld=[]){
  const op=sim.operation;if(!op||op.phase!==stage||sim.phase!=='combat')return;
  if(stage==='setup'){
    for(const edge of edges)if(edge.interact&&getOperationAction(sim,edge.seat,true).canInteract){startOperation(sim,portalHeld);break;}
    return;
  }
  if(stage==='working'&&op.task?.relays){
    for(const edge of edges){
      if(!edge?.interact)continue;
      const action=getOperationAction(sim,edge.seat,true);
      if(!action.canInteract||action.interaction!=='relay')continue;
      const relay=op.task.relays[edge.seat];relay.active=true;
      sim.ev({t:'relayOn',hero:edge.seat,x:relay.x,z:relay.z});
    }
    updateRelayTask(sim);return;
  }
  if(stage!=='boarding')return;
  for(let seat=0;seat<2;seat++)if(op.boarded[seat]&&!operationInPad(sim,seat)){
    op.boarded[seat]=false;sim.ev({t:'boardingChanged',seat,ready:false,reason:'position'});
  }
  for(const edge of edges)if(edge.interact&&getOperationAction(sim,edge.seat,true).canInteract){
    op.boarded[edge.seat]=!op.boarded[edge.seat];sim.ev({t:'boardingChanged',seat:edge.seat,ready:op.boarded[edge.seat],reason:'interaction'});
  }
  if(op.boarded.every(Boolean)&&operationInPad(sim,0)&&operationInPad(sim,1)){
    op.boardingFrom=sim.heroes.map(h=>({x:h.x,z:h.z,dx:h.dx,dz:h.dz}));
    op.boardingDuration=operationBoardDuration(sim.core,op.boardingFrom);
    op.boardingSlideDelays=operationBoardSlideDelays(sim.core,op.boardingFrom,op.boardingDuration);op.boardingElapsed=0;op.pathIndex=1;
    op.transportStage='board';op.driveSegment=null;op.vehicleSpeed=0;
    operationSetPhase(sim,'departing');
    for(const h of sim.heroes){h.vx=h.vz=0;resetDrive(h.drive);closePortal(h,true);}
    if(sim.emitter){sim.emitter.active=false;sim.emitter.aim=null;}
    sim.ev({t:'departureAccepted',nodeId:sim.run.currentNodeId});
  }
}
export function stepOperationClock(sim,dt,stage){
  const op=sim.operation;if(!op)return;
  if(op.phase===stage)op.elapsed+=dt;
  if(op.phase==='working'||op.phase==='boarding')stepSupportShield(sim,dt);
}
export function cancelOperationBoarding(sim){
  const op=sim.operation;if(sim.phase!=='combat'||op?.phase!=='boarding')return false;
  const changed=op.boarded.some(Boolean);op.boarded=[false,false];op.inputArmed=[false,false];
  if(changed)sim.ev({t:'boardingChanged',seat:null,ready:false,reason:'pause'});
  return changed;
}

// Keep the operation entry point stable for the projectile solver. Rotation,
// cooldown and continuous contact live together in the support ability module.
export function operationShieldContact(sim,p,dt,timeOffset=0){
  return supportShieldContact(sim,p,dt,timeOffset);
}
