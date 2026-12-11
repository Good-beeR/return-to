import { CFG } from './config.js';
import { TAU, segAABB } from './math.js';

// A support source is only needed when the remaining encounter cannot fire
// interceptable ammunition. Pending ranged reinforcements count as a source.
export function needsHazard(sim){
  if(sim.phase!=='combat')return false;
  const live=sim.enemies.filter(e=>!e.dead);
  return live.length>0&&live.every(e=>!CFG.enemy[e.type].providesAmmo)&&
    !sim.spawnQueue.some(e=>!e.done&&CFG.enemy[e.type].providesAmmo);
}
export function hazardLane(sim,em,dx,dz,max=CFG.proj.neutralSpeed*CFG.proj.neutralLife){
  let t=1;
  for(const w of sim.walls){if(w.broken||w.emitterBase)continue;
    const hit=segAABB(em.x,em.z,dx*max,dz*max,CFG.proj.orbR,w);
    if(hit!==null)t=Math.min(t,hit);
  }
  return max*t;
}
export function chooseHazardAim(sim,em){
  // Randomized sweep, not player tracking. Reject short wall-bound shots;
  // targets, including the reactor, never steer the selection.
  const start=sim.rng()*TAU;
  const lanes=[];
  for(let i=0;i<32;i++){
    const a=start+i*TAU/32,dx=Math.cos(a),dz=Math.sin(a);
    const distance=hazardLane(sim,em,dx,dz);
    if(distance>=CFG.proj.emitterMuzzle+CFG.proj.emitterClearance)lanes.push({dx,dz,distance});
  }
  return lanes.length?lanes[Math.floor(sim.rng()*lanes.length)]:null;
}
export function createHazard(def){return def.emitter?{...def.emitter,t:CFG.proj.emitterInitial,period:CFG.proj.emitterInitial,angle:0,pulse:0,dx:0,dz:1,aim:null,active:false}:null;}
export function updateHazard(sim,dt){
  const em=sim.emitter;if(!em)return;
  const P=CFG.proj;
  em.pulse=Math.max(0,em.pulse-dt*3);
  const needed=needsHazard(sim);
  if(!needed){em.active=false;em.aim=null;em.t=em.period=P.emitterInitial;return;}
  if(!em.active){em.active=true;sim.ev({t:'emitterActive',x:em.x,z:em.z});}
  // No extra rounds while a usable environmental shot is in flight.
  if(sim.projectiles.filter(p=>!p.dead&&p.faction==='neutral').length>=P.neutralCap||sim.projectiles.filter(p=>!p.dead).length>=P.maxProj){em.aim=null;em.t=Math.max(em.t,P.emitterWindup);return;}
  em.t=Math.max(0,em.t-dt);
  if(!em.aim&&em.t<=P.emitterWindup){
    em.aim=chooseHazardAim(sim,em);
    if(!em.aim){em.t=.5;return;}
    em.dx=em.aim.dx;em.dz=em.aim.dz;em.angle=Math.atan2(em.dx,em.dz);em.t=P.emitterWindup;
  }
  if(em.t<=0&&em.aim){
    const {dx,dz}=em.aim,off=P.emitterMuzzle;
    if(hazardLane(sim,em,dx,dz)>off+.05&&sim.addProjectile({kind:'orb',faction:'neutral',x:em.x+dx*off,z:em.z+dz*off,vx:dx*P.neutralSpeed,vz:dz*P.neutralSpeed,baseDamage:P.neutralDmg,life:P.neutralLife})){
      em.pulse=1;sim.ev({t:'emitterFire',x:em.x,z:em.z,dx,dz});
    }
    em.aim=null;em.period=em.t=P.emitterPeriod+sim.rng()*P.emitterJitter;
  }
}
