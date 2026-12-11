import { clamp, segAABB } from './math.js';

// Bounded vector acceleration for driven motion. Knockback remains a separate
// impulse channel, so releasing a key cannot cancel a hit or resurrect old drift.
export function createDrive(){return {vx:0,vz:0,ax:0,az:0,tx:0,tz:0};}
export function resetDrive(d){Object.assign(d,createDrive());return d;}
export function stopDrive(d,dt=0){
  const vx=d.vx,vz=d.vz;resetDrive(d);
  if(dt>0){d.ax=-vx/dt;d.az=-vz/dt;}
}
export function stepDrive(d,tx,tz,profile,dt){
  if(!(dt>0))return {x:0,z:0};
  const ox=d.vx,oz=d.vz,deltaX=tx-ox,deltaZ=tz-oz,difference=Math.hypot(deltaX,deltaZ);
  const speed=Math.hypot(ox,oz),desiredSpeed=Math.hypot(tx,tz);
  const reversing=ox*tx+oz*tz<0;
  const turning=speed>.01&&desiredSpeed>.01&&(ox*tx+oz*tz)/(speed*desiredSpeed)<.95;
  const rate=desiredSpeed<speed-.01||reversing?profile.braking:turning?(profile.turnAcceleration??profile.acceleration):profile.acceleration;
  const time=difference>1e-8?Math.min(dt,difference/rate):0;
  const ax=difference>1e-8?deltaX/difference*rate:0,az=difference>1e-8?deltaZ/difference*rate:0;
  const vx=time<dt?tx:ox+ax*time,vz=time<dt?tz:oz+az*time;
  // Integrate the acceleration phase and remaining constant velocity exactly.
  const travel={x:ox*time+.5*ax*time*time+vx*(dt-time),z:oz*time+.5*az*time*time+vz*(dt-time)};
  d.vx=Math.abs(vx)<1e-9?0:vx;d.vz=Math.abs(vz)<1e-9?0:vz;
  d.ax=(d.vx-ox)/dt;d.az=(d.vz-oz)/dt;d.tx=tx;d.tz=tz;
  return travel;
}
export function clipDrive(d,planned,actual,dt){
  const nx=actual.x-planned.x,nz=actual.z-planned.z,length=Math.hypot(nx,nz);
  if(length<1e-7)return;
  const inward=(d.vx*nx+d.vz*nz)/length;
  if(inward>=0)return;
  const ox=d.vx,oz=d.vz;
  d.vx-=nx/length*inward;d.vz-=nz/length*inward;
  if(dt>0){d.ax+=(d.vx-ox)/dt;d.az+=(d.vz-oz)/dt;}
}
export function sweepBodyStep(start,dx,dz,radius,walls){
  let x=start.x,z=start.z,rx=dx,rz=dz;
  // Up to three contacts allow a diagonal move to slide along cover and then
  // stop in a corner. The same sweep also guards dynamic separation pushes.
  for(let contact=0;contact<3&&Math.hypot(rx,rz)>1e-9;contact++){
    let hit=null;
    for(const wall of walls){
      if(wall.broken)continue;
      const t=segAABB(x,z,rx,rz,radius,wall);if(t===null||t>=1)continue;
      if(t<1e-8){
        const nx=x-clamp(x,wall.x-wall.hw,wall.x+wall.hw),nz=z-clamp(z,wall.z-wall.hd,wall.z+wall.hd);
        // A body already touching cover is free to leave or travel tangentially.
        if(Math.hypot(nx,nz)>1e-8&&nx*rx+nz*rz>=-1e-9)continue;
      }
      if(!hit||t<hit.t)hit={t,wall};
    }
    if(!hit){x+=rx;z+=rz;break;}
    const px=x+rx*hit.t,pz=z+rz*hit.t,w=hit.wall;
    const nx=px<w.x?-1:1,nz=pz<w.z?-1:1;
    const fx=Math.abs(Math.abs(px-w.x)-(w.hw+radius)),fz=Math.abs(Math.abs(pz-w.z)-(w.hd+radius));
    const normal=fx<fz?{x:nx,z:0}:{x:0,z:nz};
    const travel=Math.max(0,hit.t-1e-5/Math.max(1e-5,Math.hypot(rx,rz)));
    x+=rx*travel;z+=rz*travel;rx*=1-travel;rz*=1-travel;
    const inward=rx*normal.x+rz*normal.z;
    if(inward<0){rx-=normal.x*inward;rz-=normal.z*inward;}else break;
  }
  return {x:x-start.x,z:z-start.z};
}
