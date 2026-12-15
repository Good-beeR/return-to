import { CFG } from './config.js';
import { TAU, clamp, len, segAABB, segCircle } from './math.js';
import { objectiveComplete, objectiveContacts } from './objectives.js';

export const AMMO_FALLBACK_DELAY=4.5;

// A nearby usable trajectory or a stored charge is ammunition. Merely having a
// ranged chassis somewhere behind cover does not reset this drought clock.
export function hasAvailableAmmunition(sim){
  if(sim.heroes.some(h=>!!h.slot))return true;
  for(const p of sim.projectiles){
    if(p.dead)continue;const speed2=p.vx*p.vx+p.vz*p.vz;if(speed2<.16)continue;
    let horizon=1.5;
    if(p.kind==='bomb')horizon=Math.min(horizon,p.fuse);
    if(p.faction==='neutral')horizon=Math.min(horizon,p.life-p.age);
    if(horizon<=0)continue;
    for(const hero of sim.heroes){
      if(p.lastOwner===hero.id&&(!p.ownerCleared||sim.time<p.lockUntil))continue;
      const t=clamp(((hero.x-p.x)*p.vx+(hero.z-p.z)*p.vz)/speed2,0,horizon);
      const x=p.x+p.vx*t,z=p.z+p.vz*t;
      if(len(x-hero.x,z-hero.z)>CFG.hero.catchRange+CFG.hero.deviceOff+p.radius+CFG.hero.speed*t)continue;
      if(!sim.losClear(p.x,p.z,x,z,p.radius)||!sim.losClear(hero.x,hero.z,x,z,p.radius))continue;
      const coreHit=segCircle(p.x,p.z,x-p.x,z-p.z,p.radius,sim.core.x,sim.core.z,sim.core.radius);
      if(coreHit!==null&&coreHit<1-1e-8)continue;
      if(t>0&&objectiveContacts(sim,p,t).some(contact=>contact.fraction<1-1e-8))continue;
      return true;
    }
  }
  return false;
}
export function needsHazard(sim){
  if(!sim.isLive())return false;
  const live=sim.enemies.filter(e=>!e.dead);
  const onlyMelee=live.length>0&&live.every(e=>!CFG.enemy[e.type].providesAmmo)&&
    !sim.spawnQueue.some(e=>!e.done&&CFG.enemy[e.type].providesAmmo);
  if(onlyMelee)return true;
  if(!sim.operation||sim.getEncounter().objective.kind==='lesson')return false; // The lesson owns its ammunition and readiness gate.
  const opening=sim.operation.director?.openingBomb;
  if(opening&&opening!=='done')return false;
  const unresolved=sim.operation.phase==='working'&&!objectiveComplete(sim)&&
    sim.operation.task.clamps?.some(c=>!c.locked&&c.remainingHits>0);
  return (unresolved||live.length>0)&&(sim.emitter?.drought??0)>=AMMO_FALLBACK_DELAY;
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
export function createHazard(def){return def.emitter?{...def.emitter,t:CFG.proj.emitterInitial,period:CFG.proj.emitterInitial,angle:0,pulse:0,dx:0,dz:1,aim:null,active:false,drought:0}:null;}
export function updateHazard(sim,dt){
  const em=sim.emitter;if(!em)return;
  const P=CFG.proj;
  em.pulse=Math.max(0,em.pulse-dt*3);
  if(sim.operation)em.drought=sim.isLive()&&!hasAvailableAmmunition(sim)?(em.drought??0)+dt:0;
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
