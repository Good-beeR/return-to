import { len, norm } from './math.js';

// Gameplay seconds and radians. Rendering reads this state; it owns no clocks.
export const SHIELD_TUNING=Object.freeze({
  radius:2.2,halfAngle:Math.PI/3,duration:8,cooldownDuration:24,angularSpeed:Math.PI/12
});

export function createSupportShield(heading){
  const d=norm(heading.dx,heading.dz);
  return {...SHIELD_TUNING,t:0,cooldown:0,dx:d.x,dz:d.z,pdx:d.x,pdz:d.z,
    activatedBy:null,activation:0,uses:0,hits:0};
}
export function supportShieldReady(shield){return !!shield&&shield.t<=0&&shield.cooldown<=0;}
export function activateSupportShield(sim,seat){
  const s=sim.operation?.shield,h=sim.heroes[seat];
  if(!h||h.downed||!supportShieldReady(s))return false;
  const d=norm(h.dx,h.dz);
  Object.assign(s,{t:s.duration,dx:d.x,dz:d.z,pdx:d.x,pdz:d.z,activatedBy:seat});
  s.activation++;s.uses++;
  sim.ev({t:'shieldOn',hero:seat,x:sim.core.x,z:sim.core.z,dx:d.x,dz:d.z,activation:s.activation});
  return true;
}
function shieldDirectionAt(s,time){
  const a=(s.angularSpeed??0)*time,c=Math.cos(a),q=Math.sin(a);
  return {x:s.dx*c-s.dz*q,z:s.dz*c+s.dx*q};
}
export function stepSupportShield(sim,dt){
  const s=sim.operation?.shield;if(!s||!(dt>0))return;
  s.pdx=s.dx;s.pdz=s.dz;
  if(s.t>0){
    const active=Math.min(dt,s.t),d=shieldDirectionAt(s,active);
    s.dx=d.x;s.dz=d.z;s.t=Math.max(0,s.t-dt);
    if(s.t<=1e-9){
      s.t=0;s.cooldown=Math.max(0,s.cooldownDuration-(dt-active));
      sim.ev({t:'shieldOff',x:sim.core.x,z:sim.core.z});
    }
  }else if(s.cooldown>0){
    s.cooldown=Math.max(0,s.cooldown-dt);
    if(s.cooldown<=1e-9){s.cooldown=0;sim.ev({t:'shieldReady',x:sim.core.x,z:sim.core.z});}
  }
}

// A linear relative trajectory against a circle. The stable quadratic root
// also handles the tiny segments used by the curvature-bounded subdivision.
function shieldLinearEntry(x,z,dx,dz,radius){
  const c=x*x+z*z-radius*radius;if(c<=0)return 0;
  const a=dx*dx+dz*dz;if(a===0)return null;
  const dot=x*dx+z*dz,u=Math.max(0,Math.min(1,-dot/a));
  if(len(x+dx*u,z+dz*u)>radius+1e-12)return null;
  const denominator=-dot+Math.sqrt(Math.max(0,dot*dot-a*c));
  if(denominator<=0)return null;
  const t=c/denominator;return t>=0&&t<=1+1e-10?Math.min(1,t):null;
}
// Linear interpolation of a moving endpoint has positional error no larger
// than R*omega²*interval²/8. Inflate the trial chord by that bound, reject
// impossible intervals, then search left first. Close grazing hits cannot be
// discarded merely because conservative advancement converged too slowly.
function shieldMovingCapContact(s,ox,oz,vx,vz,r,sign,start,end,timeOffset){
  const R=s.radius,omega=s.angularSpeed??0;
  const endpoint=t=>{
    const d=shieldDirectionAt(s,timeOffset+t),a=sign*s.halfAngle,c=Math.cos(a),q=Math.sin(a);
    return {x:R*(d.x*c-d.z*q),z:R*(d.z*c+d.x*q)};
  };
  const search=(a,b,ea,eb,depth)=>{
    const span=b-a,x=ox+vx*a-ea.x,z=oz+vz*a-ea.z;
    if(len(x,z)<=r+1e-10)return a;
    const error=R*omega*omega*span*span/8;
    const dx=vx*span-(eb.x-ea.x),dz=vz*span-(eb.z-ea.z);
    const entry=shieldLinearEntry(x,z,dx,dz,r+error);
    if(entry===null)return null;
    // The returned contact is conservative by at most 2e-10 world units.
    if(error<=1e-10||depth>=32)return a+span*entry;
    const middle=(a+b)*.5,em=endpoint(middle);
    const left=search(a,middle,ea,em,depth+1);
    return left!==null?left:search(middle,b,em,eb,depth+1);
  };
  return search(start,end,endpoint(start),endpoint(end),0);
}

// Continuous inward-only arc contact. timeOffset is time already consumed by
// the shared projectile solver: every projectile sees the same rotating shell.
// The clock is advanced once, after all contacts, by stepSupportShield.
export function supportShieldContact(sim,p,dt,timeOffset=0){
  const op=sim.operation,s=op?.shield;
  if(!s||s.t<=0||timeOffset>s.t+1e-9||sim.phase!=='combat'||!['working','boarding'].includes(op.phase)||!(dt>0))return null;
  const horizon=Math.max(0,Math.min(dt,s.t-timeOffset)),vx=p.vx,vz=p.vz,a=vx*vx+vz*vz;
  if(a<1e-12)return null;
  const ox=p.x-sim.core.x,oz=p.z-sim.core.z,R=s.radius,r=p.radius??0;
  const dot=ox*vx+oz*vz,closest=-dot/a;
  if(closest<=0)return null; // Outgoing or tangential ammunition always passes.
  const end=Math.min(horizon,closest),distance2=ox*ox+oz*oz,outer=R+r,inner=Math.max(0,R-r);
  if(distance2<inner*inner-1e-9)return null; // Born inside the shield.
  const disc=dot*dot-a*(distance2-outer*outer);
  if(disc<0)return null;
  const entering=(-dot-Math.sqrt(disc))/a;
  if(Math.max(0,entering)>end+1e-9)return null;
  const start=Math.min(end,Math.max(0,entering));
  let shellEnd=end;
  const innerDisc=dot*dot-a*(distance2-inner*inner);
  if(innerDisc>=0){const leaving=(-dot-Math.sqrt(innerDisc))/a;if(leaving>=0)shellEnd=Math.min(shellEnd,leaving);}
  if(shellEnd<start-1e-9)return null;
  let best=null;
  const offer=t=>{
    if(t===null||t< -1e-9||t>horizon+1e-9)return;
    const x=ox+vx*t,z=oz+vz*t;
    if(vx*x+vz*z>=-1e-9)return;
    if(best===null||t<best)best=Math.max(0,t);
  };
  // The curved face is a static circle; only its accepted angular interval
  // rotates. At the entry instant evaluate that interval at the actual time.
  const x=ox+vx*start,z=oz+vz*start,d=len(x,z),heading=shieldDirectionAt(s,timeOffset+start);
  if(d>0&&(x*heading.x+z*heading.z)/d>=Math.cos(s.halfAngle)-1e-9)offer(start);
  for(const sign of [-1,1])offer(shieldMovingCapContact(s,ox,oz,vx,vz,r,sign,start,shellEnd,timeOffset));
  return best===null?null:best/dt;
}
