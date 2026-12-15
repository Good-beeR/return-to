import { sampleEntityPose, sampleOperationTransport } from './presentation.js';

// Only presentation/gameplay state crosses the wire. Random generators,
// connection credentials and Simulation methods stay on their owning side.
export const SNAPSHOT_FIELDS=Object.freeze([
  'seed','tutorialEnabled','operationsEnabled','time','phase','room','roomVersion','levelId','nextAttackAt','nextId',
  'stats','team','core','heroes','projectiles','enemies','spawnQueue','walls',
  'barrel','emitter','waveIndex','waveT','failT','endDelay',
  'defeatReason','tutorial','run','operation'
]);

const cloneState=value=>JSON.parse(JSON.stringify(value,(_key,item)=>item instanceof Set?[...item]:item));

export function captureState(sim){
  const state={};
  for(const key of SNAPSHOT_FIELDS)if(sim[key]!==undefined)state[key]=sim[key];
  return cloneState(state);
}

function previousPose(entity,previous,interpolate,fromAlpha){
  const pose=interpolate&&previous?sampleEntityPose(previous,fromAlpha):entity;
  entity.px=pose.x;
  entity.pz=pose.z;
  if(typeof entity.dx==='number'){
    entity.pdx=pose.dx;
    entity.pdz=pose.dz;
  }
  if(Number.isFinite(entity.chassisYaw)){
    // Chassis yaw is unwrapped and independent of the pilot's aim. Resume
    // from the exact displayed heading when two snapshots arrive mid-turn.
    const yaw=previous?.chassisYaw,start=previous?.prevChassisYaw??yaw;
    entity.prevChassisYaw=interpolate&&Number.isFinite(yaw)?start+(yaw-start)*fromAlpha:entity.chassisYaw;
  }
  return entity;
}

// The receiver keeps its Simulation prototype for read-only queries such as
// releaseTrace. It must not step this replica while online. Disable interpolation
// on the first snapshot and whenever the network epoch changes (a full restart).
export function applyState(sim,state,{interpolate=true,fromAlpha=1}={}){
  const next=cloneState(state);
  const sameRoom=sim.room===next.room&&sim.roomVersion===next.roomVersion;
  const blend=interpolate&&sameRoom;
  for(const key of ['heroes','enemies','projectiles']){
    const old=new Map((sim[key]||[]).map(entity=>[entity.id,entity]));
    next[key]=(next[key]||[]).map(entity=>previousPose(entity,old.get(entity.id),blend,fromAlpha));
  }
  for(const projectile of next.projectiles)projectile.hitIds=new Set(projectile.hitIds||[]);
  if(next.core)previousPose(next.core,sim.core,blend,fromAlpha);
  if(next.barrel)previousPose(next.barrel,sim.barrel,blend,fromAlpha);
  if(next.operation){
    const transport=blend&&sim.operation?sampleOperationTransport(sim.operation,fromAlpha):sampleOperationTransport(next.operation,1);
    next.operation.pRideMix=transport.rideMix;
    next.operation.pVehicleDistance=transport.distance;
  }
  const shield=next.operation?.shield,previousShield=sim.operation?.shield;
  if(shield){
    // The rotating arc has no independent client clock. Blend only a continuing
    // activation; a fresh activation or a new scene starts at its exact heading.
    const pose=blend&&shield.t>0&&previousShield?.t>0&&shield.activation===previousShield.activation
      ?sampleEntityPose({...previousShield,x:0,z:0,px:0,pz:0},fromAlpha):shield;
    shield.pdx=pose.dx;shield.pdz=pose.dz;
  }
  // The legacy total is derived from the two synchronized hero bodies.
  for(const key of SNAPSHOT_FIELDS)if(key!=='team'&&Object.hasOwn(next,key))sim[key]=next[key];
  sim.events.length=0;
  return sim;
}
