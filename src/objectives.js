import { segCircle } from './math.js';

// Authored anchors are immutable content; progress belongs to this operation.
// Low fixtures collide with projectiles, while chassis can step over them.
export function createObjectiveState(sim){
  const def=sim.getEncounter().objective,kind=def.kind==='lesson'?'lesson':def.task??'timed';
  const anchors=sim.getLevel().operation;
  const clamps=kind==='clamps'||kind==='launch'?(anchors.clamps??[]).map(anchor=>({
    id:anchor.id,x:anchor.x,z:anchor.z,radius:anchor.radius,
    maxHits:anchor.hits??1,remainingHits:anchor.hits??1,hitBy:null,
    ...(kind==='launch'?{locked:true}:{})
  })):[];
  if(kind==='relays'||kind==='launch')return {kind,clamps,complete:false,relays:anchors.relays.map(r=>({...r,active:false}))};
  return {kind,clamps,complete:kind!=='clamps'};
}
export function objectiveComplete(sim){
  const task=sim.operation?.task;
  return !task||task.complete;
}
export function updateRelayTask(sim){
  const op=sim.operation,task=op?.task;
  if(!task?.relays||task.complete||!task.relays.every(r=>r.active))return;
  if(task.kind==='relays'){
    task.complete=true;sim.ev({t:'objectiveComplete',kind:'relays'});
  }else if(op.workElapsed+1e-8>=21&&task.clamps[0].locked){
    const stop=task.clamps[0];stop.locked=false;stop.openedAt=op.elapsed;
    sim.ev({t:'stopOpened',x:stop.x,z:stop.z});
  }
}
export function objectiveContacts(sim,p,dt){
  const op=sim.operation;
  if(sim.phase!=='combat'||op?.phase!=='working'||!op.task?.clamps?.length||p.dead||!(dt>0))return [];
  const dx=p.vx*dt,dz=p.vz*dt,contacts=[];
  for(const clamp of op.task.clamps){
    if(clamp.locked||clamp.remainingHits<=0)continue;
    const fraction=segCircle(p.x,p.z,dx,dz,p.radius,clamp.x,clamp.z,clamp.radius);
    if(fraction!==null)contacts.push({fraction,kind:'objective',ref:clamp});
  }
  return contacts;
}
export function hitObjective(sim,p,clamp){
  const task=sim.operation?.task;
  if(sim.phase!=='combat'||sim.operation?.phase!=='working'||!task?.clamps?.includes(clamp)||clamp.locked||clamp.remainingHits<=0)return false;
  if(p.faction!=='friendly'){
    sim.ev({t:'objectiveBlocked',clampId:clamp.id,x:clamp.x,z:clamp.z,kind:p.kind,faction:p.faction});return false;
  }
  clamp.remainingHits=Math.max(0,clamp.remainingHits-1);
  clamp.hitBy=p.lastOwner===0||p.lastOwner===1?p.lastOwner:null;
  sim.ev({t:'objectiveHit',clampId:clamp.id,x:clamp.x,z:clamp.z,hero:clamp.hitBy,
    remainingHits:clamp.remainingHits,kind:p.kind,faction:p.faction});
  if(!task.complete&&task.clamps.every(c=>c.remainingHits===0)){
    task.complete=true;sim.ev({t:'objectiveComplete',kind:task.kind});
  }
  return true;
}
