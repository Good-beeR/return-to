import { CFG } from './config.js';
import { len, norm, clamp, rotToward } from './math.js';
import { traceProjectileContact } from './projectiles.js';
import { getEffectiveUpgrades, RETURN_UPGRADE_TUNING } from './upgrades.js';

const AIM_ASSIST_EPS = 1e-9;

export function payloadSpeed(payload){
  return (payload?.kind==='barrel'?CFG.barrel.releaseSpeed:payload?.kind==='bomb'?CFG.proj.bombSpeed*1.2:CFG.proj.returnSpeed)*(1+CFG.combo.speedPer*(payload?.combo||0));
}

function aimShotProbe(sim,h,dx,dz,speed){
  return {id:sim.nextId,kind:'orb',faction:'friendly',x:h.x,z:h.z,
    vx:dx*speed,vz:dz*speed,radius:CFG.proj.orbR,age:0,life:0,
    lastOwner:h.id,ownerCleared:false,lockUntil:sim.time+CFG.proj.selfLock};
}

// A stateless correction to the next orb's direction, never to the robot.
// Current geometry only: no target memory, following or velocity prediction.
export function shotAssist(sim,h){
  const facing=norm(h.dx,h.dz),raw={dx:facing.x,dz:facing.z,assisted:false,angle:0};
  if(h.slot?.kind!=='orb'||len(facing.x,facing.z)<.5)return raw;
  const speed=payloadSpeed(h.slot),range=CFG.hero.aimAssistRange;
  const probe=aimShotProbe(sim,h,raw.dx,raw.dz,speed);
  let rawRange=range;
  for(const enemy of sim.enemies)if(!enemy.dead)rawRange=Math.max(rawRange,len(enemy.x-h.x,enemy.z-h.z)+enemy.radius+probe.radius);
  const rawContact=traceProjectileContact(sim,probe,rawRange/speed);
  // A precise shot is already the player's choice, even at a farther target.
  if(rawContact?.kind==='enemy')return raw;
  let best=null;const candidates=[];
  for(const enemy of sim.enemies){
    if(enemy.dead||enemy.state==='charge')continue;
    const movement=Math.max(len(enemy.drive?.vx||0,enemy.drive?.vz||0),len(enemy.kx||0,enemy.kz||0));
    if(movement>CFG.hero.aimAssistStillSpeed)continue; // preserve manually chosen lead
    const rx=enemy.x-h.x,rz=enemy.z-h.z,distance=len(rx,rz);
    if(distance<=AIM_ASSIST_EPS||distance>range)continue;
    const delta=Math.atan2(raw.dx*rz-raw.dz*rx,raw.dx*rx+raw.dz*rz),offset=Math.abs(delta);
    if(offset>=CFG.hero.aimAssistCone)continue;
    const fade=clamp((CFG.hero.aimAssistCone-offset)/CFG.hero.aimAssistFade,0,1);
    const rangeFade=CFG.hero.aimAssistRangeFade>0?clamp((range-distance)/CFG.hero.aimAssistRangeFade,0,1):1;
    const motionFade=CFG.hero.aimAssistStillSpeed>0?clamp(1-movement/CFG.hero.aimAssistStillSpeed,0,1):1;
    const budget=CFG.hero.aimAssistMax*fade*rangeFade*motionFade;
    const hitHalf=Math.asin(clamp((enemy.radius+probe.radius)/distance,0,1));
    const miss=Math.max(0,offset-hitHalf);
    // Help only as far as the near edge of a hit. It approaches zero when the
    // player's own ray starts hitting; never snap a near hit three degrees in.
    const angle=Math.sign(delta)*Math.min(miss+AIM_ASSIST_EPS,budget);
    if(Math.abs(angle)<=AIM_ASSIST_EPS)continue;
    const candidateTime=distance/speed;
    if(rawContact&&rawContact.time<=candidateTime+AIM_ASSIST_EPS)continue;
    const center=traceProjectileContact(sim,aimShotProbe(sim,h,rx/distance,rz/distance,speed),candidateTime);
    if(center?.kind!=='enemy'||center.ref.id!==enemy.id)continue;
    const cosine=Math.cos(angle),sine=Math.sin(angle);
    const dx=raw.dx*cosine-raw.dz*sine,dz=raw.dx*sine+raw.dz*cosine;
    const contact=traceProjectileContact(sim,aimShotProbe(sim,h,dx,dz,speed),range/speed);
    // Partial help on the fringe may still miss. Requiring a guaranteed hit
    // would introduce another on/off jump at the edge of the assist budget.
    // Never redirect into an earlier obstacle, teammate, core or counter-shot.
    if(contact&&contact.time<=candidateTime+AIM_ASSIST_EPS&&
      (contact.kind!=='enemy'||contact.ref.id!==enemy.id))continue;
    const candidate={dx,dz,assisted:true,angle,offset,distance,id:enemy.id,time:candidateTime};
    candidates.push(candidate);
    if(!best||offset<best.offset-AIM_ASSIST_EPS||
      Math.abs(offset-best.offset)<=AIM_ASSIST_EPS&&(distance<best.distance-AIM_ASSIST_EPS||
      Math.abs(distance-best.distance)<=AIM_ASSIST_EPS&&enemy.id<best.id)){
      best=candidate;
    }
  }
  if(best){
    // Two equally plausible targets should not flip the line between them.
    // Fade to the player's own direction as opposing candidates become tied.
    let confidence=1;
    for(const candidate of candidates)if(candidate.angle*best.angle<0){
      confidence=Math.min(confidence,clamp((candidate.offset-best.offset)/CFG.hero.aimAssistFade,0,1));
    }
    if(confidence<1){
      const angle=best.angle*confidence;
      if(Math.abs(angle)<=AIM_ASSIST_EPS)return raw;
      const cosine=Math.cos(angle),sine=Math.sin(angle);
      const dx=raw.dx*cosine-raw.dz*sine,dz=raw.dx*sine+raw.dz*cosine;
      const contact=traceProjectileContact(sim,aimShotProbe(sim,h,dx,dz,speed),range/speed);
      if(contact&&contact.time<=best.time+AIM_ASSIST_EPS&&
        (contact.kind!=='enemy'||contact.ref.id!==best.id))return raw;
      best={dx,dz,assisted:true,angle};
    }
  }
  return best?{dx:best.dx,dz:best.dz,assisted:true,angle:best.angle}:raw;
}

export function resolvedAimDirection(sim,h){return shotAssist(sim,h);}

// Pure launch description shared by the real release and its preview. Payload
// properties remain intrinsic; relaying a split branch never compounds scaling.
export function returnedShotSpecs(sim,h,direction=resolvedAimDirection(sim,h)){
  const payload=h.slot??{kind:'orb',baseDamage:CFG.proj.orbDmg,combo:0};
  const intrinsic=payload.intrinsicPayload??{
    baseDamage:payload.baseDamage,baseSpeed:payload.baseSpeed,
    teamDamage:payload.teamDamage,coreDamage:payload.coreDamage
  };
  const source={...intrinsic,
    teamDamage:intrinsic.teamDamage??(payload.kind==='bomb'?CFG.team.bombDamage:payload.kind==='barrel'?CFG.team.barrelDamage:CFG.team.orbDamage),
    coreDamage:intrinsic.coreDamage??(payload.kind==='bomb'?CFG.proj.bombCoreDmg:payload.kind==='barrel'?CFG.proj.barrelCoreDmg:CFG.proj.orbCoreDmg)};
  const upgrades=getEffectiveUpgrades(sim,h),orb=payload.kind==='orb';
  const split=orb&&upgrades.splitter&&!payload.splitBranch;
  const scale=split?RETURN_UPGRADE_TUNING.splitDamageScale:
    orb&&payload.splitBranch?(payload.splitDamageScale??RETURN_UPGRADE_TUNING.splitDamageScale):1;
  const angles=split?[-RETURN_UPGRADE_TUNING.splitAngle,RETURN_UPGRADE_TUNING.splitAngle]:[0];
  return angles.map(angle=>{
    const cosine=Math.cos(angle),sine=Math.sin(angle);
    return {kind:payload.kind,dx:direction.dx*cosine-direction.dz*sine,dz:direction.dz*cosine+direction.dx*sine,
      assisted:direction.assisted,angle:direction.angle??0,spreadAngle:angle,baseDamage:source.baseDamage*scale,
      teamDamage:source.teamDamage===undefined?undefined:source.teamDamage*scale,
      coreDamage:source.coreDamage===undefined?undefined:source.coreDamage*scale,
      intrinsicPayload:{...source},splitBranch:!!(split||payload.splitBranch),splitDamageScale:scale,
      pierceRemaining:orb&&upgrades.piercer?RETURN_UPGRADE_TUNING.pierceEnemies:0,
      combo:payload.combo??0,fuse:payload.fuse,speed:payloadSpeed(payload)};
  });
}

export function updateAim(sim,h,cmd,dt,chassis='standard'){
  const direct=cmd.aim&&len(cmd.aim.x,cmd.aim.z)>.01,turn=clamp(cmd.turn||0,-1,1),mx=cmd.mx||0,mz=cmd.mz||0;
  if(direct){
    const d=norm(cmd.aim.x,cmd.aim.z);h.dx=d.x;h.dz=d.z;
  }else if(turn){
    const angle=Math.atan2(h.dz,h.dx)+turn*CFG.hero.turnRate*dt;
    h.dx=Math.cos(angle);h.dz=Math.sin(angle);
  }else if(chassis==='tracks'){
    // Reverse without pointing backwards. Once explicitly aimed, the
    // emitter stays independent while holding a payload or catching.
    if(h.manualAim&&(h.slot||cmd.catch))return;
    if((Math.abs(cmd.steering||0)>.01||len(mx,mz)>.15)&&!(h.ability?.activeT>0)){
      const d=rotToward(h.dx,h.dz,Math.sin(h.chassisYaw),Math.cos(h.chassisYaw),CFG.hero.turnRate*dt);
      h.dx=d.x;h.dz=d.z;
    }
  }else if(chassis!=='hover'&&len(mx,mz)>.15&&!(h.ability?.id==='boost'&&(h.ability.activeT>0||cmd.abilityPressed&&!h.ability.pressed&&h.ability.charges>0))){
    // One angular speed for movement and deliberate turns, independent of
    // portal/payload state. Receiving or releasing a shot never changes it.
    // Explicit turn/right-stick input above always wins over movement.
    const d=rotToward(h.dx,h.dz,mx,mz,CFG.hero.turnRate*dt);
    h.dx=d.x;h.dz=d.z;
  }
  h.manualAim=!!(direct||turn);
}

