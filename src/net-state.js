import { sampleEntityPose } from './presentation.js';

// Only presentation/gameplay state crosses the wire. Random generators,
// connection credentials and Simulation methods stay on their owning side.
export const SNAPSHOT_FIELDS=Object.freeze([
  'seed','tutorialEnabled','time','phase','room','roomVersion','nextAttackAt','nextId',
  'stats','team','core','heroes','projectiles','enemies','spawnQueue','walls',
  'barrel','emitter','waveIndex','waveT','intermissionT','failT','endDelay',
  'defeatReason','tutorial'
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
  if(next.barrel)previousPose(next.barrel,sim.barrel,blend,fromAlpha);
  for(const key of SNAPSHOT_FIELDS)if(Object.hasOwn(next,key))sim[key]=next[key];
  sim.events.length=0;
  return sim;
}
