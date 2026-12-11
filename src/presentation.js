import { clamp } from './math.js';

// Linear angle interpolation follows the short arc at a constant angular speed.
export function sampleEntityPose(entity,alpha=1){
  const t=clamp(alpha,0,1);
  const x=t===1?entity.x:(entity.px??entity.x)+(entity.x-(entity.px??entity.x))*t;
  const z=t===1?entity.z:(entity.pz??entity.z)+(entity.z-(entity.pz??entity.z))*t;
  if(typeof entity.dx!=='number')return {x,z};
  if(t===1)return {x,z,dx:entity.dx,dz:entity.dz};
  if(t===0)return {x,z,dx:entity.pdx??entity.dx,dz:entity.pdz??entity.dz};
  const start=Math.atan2(entity.pdz??entity.dz,entity.pdx??entity.dx),end=Math.atan2(entity.dz,entity.dx);
  const delta=Math.atan2(Math.sin(end-start),Math.cos(end-start)),angle=start+delta*t;
  return {x,z,dx:Math.cos(angle),dz:Math.sin(angle)};
}
