import { clamp } from '../math.js';
import { CFG } from '../config.js';

// Presentation only: thrust and braking tilt the shell, while the simulation
// retains full ownership of position, collision and the exact portal direction.
export const HOVER_PROFILES = Object.freeze({
  hero:    Object.freeze({lift:.060,bob:.006,hz:.66,bank:.045,pitch:.038,thrustBank:.115,thrustPitch:.105,response:28,speed:CFG.hero.speed,acceleration:CFG.hero.acceleration}),
  shooter: Object.freeze({lift:.070,bob:.008,hz:.75,bank:.040,pitch:.033,thrustBank:.095,thrustPitch:.085,response:24,speed:CFG.enemy.shooter.strafe,acceleration:CFG.enemy.shooter.acceleration}),
  shield:  Object.freeze({lift:.035,bob:.003,hz:.43,bank:.018,pitch:.016,thrustBank:.040,thrustPitch:.038,response:16,speed:CFG.enemy.shield.speed,acceleration:CFG.enemy.shield.acceleration}),
  bomber:  Object.freeze({lift:.050,bob:.005,hz:.55,bank:.026,pitch:.023,thrustBank:.062,thrustPitch:.055,response:18,speed:CFG.enemy.bomber.speed,acceleration:CFG.enemy.bomber.acceleration}),
  rammer:  Object.freeze({lift:.042,bob:.003,hz:.50,bank:.030,pitch:.032,thrustBank:.068,thrustPitch:.066,response:23,speed:5.5,acceleration:CFG.enemy.rammer.acceleration})
});
export function damp(value,target,rate,dt){return value+(target-value)*(-Math.expm1(-rate*Math.max(0,dt)));}
export function createHoverMotion(){return {vx:0,vz:0,ax:0,az:0,lastVx:0,lastVz:0,pitch:0,roll:0,pitchV:0,rollV:0,lift:0,liftV:0,thrust:0,sideThrust:0,forwardThrust:0,stagger:0,staggerX:0,staggerZ:0,wasStunned:false};}
export function resetHoverMotion(m,profile){Object.assign(m,createHoverMotion(),{lift:profile.lift});return m;}
export function sampleHoverVelocity(entity,dt){
  if(!(dt>0))return {vx:0,vz:0};
  const velocity={vx:(entity.x-entity.px)/dt,vz:(entity.z-entity.pz)/dt};
  if(entity.drive&&!(entity.stun>0)){velocity.ax=entity.drive.ax;velocity.az=entity.drive.az;}
  return velocity;
}
// Exact critically damped spring for a fixed target during this render step.
// It settles once after a command or impact; there is no looping idle rocking.
export function settleSpring(value,velocity,target,frequency,dt){
  const offset=value-target,c=velocity+frequency*offset,decay=Math.exp(-frequency*dt);
  return {value:target+(offset+c*dt)*decay,velocity:(velocity-frequency*c*dt)*decay};
}

// The mast flexes independently of the heavy chassis. Angular frequency and
// exponential decay are in radians/s and 1/s respectively. Length is in world units.
export const ANTENNA_PROFILES=Object.freeze([
  Object.freeze({length:.265,restZ:0,frequency:24,decay:12,drag:.21,bend:.30}),    // Atlas
  Object.freeze({length:.315,restZ:-.14,frequency:20,decay:9,drag:.24,bend:.28}) // Vector
]);
export function createAntennaMotion(){return {x:0,z:0,vx:0,vz:0};}
export function updateAntennaMotion(m,profile,drive,yaw,kick,dt){
  if(!(dt>0))return m;
  const c=Math.cos(yaw),s=Math.sin(yaw),speed=HOVER_PROFILES.hero.speed;
  const forward=clamp((s*drive.vx+c*drive.vz)/speed,-1,1);
  const side=clamp((c*drive.vx-s*drive.vz)/speed,-1,1);
  // Air drag bends the tip against travel. Braking reverses the inertial
  // load before the chassis stops. Only local pitch and roll are animated.
  const {frequency:w,decay:d,drag,bend}=profile;
  const targetX=clamp(-forward*drag-drive.forwardThrust*bend+kick,-.48,.48);
  const targetZ=clamp(side*drag+drive.sideThrust*bend,-.48,.48);
  // Exact underdamped spring for this sample, with a damped frequency w.
  const envelope=Math.exp(-d*dt),a=envelope*Math.cos(w*dt),b=envelope*Math.sin(w*dt)/w;
  const dx=m.x-targetX,dz=m.z-targetZ,k=w*w+d*d;
  m.x=targetX+(a+d*b)*dx+b*m.vx;
  m.z=targetZ+(a+d*b)*dz+b*m.vz;
  m.vx=(a-d*b)*m.vx-k*b*dx;
  m.vz=(a-d*b)*m.vz-k*b*dz;
  // Fast alternating turns and sudden stops cannot drive the joint through its seat.
  if(Math.abs(m.x)>.62){m.x=Math.sign(m.x)*.62;m.vx=0;}
  if(Math.abs(m.z)>.62){m.z=Math.sign(m.z)*.62;m.vz=0;}
  return m;
}

export function updateHoverMotion(m,profile,{vx=0,vz=0,ax,az,yaw=0,time=0,seed=0,brace=0,recoil=0,impact=0,stunned=false,charge=false,recover=false},dt){
  if(!(dt>0))return m;
  const max=profile.speed*1.6,mag=Math.hypot(vx,vz),limit=mag>max?max/mag:1,rawX=vx*limit,rawZ=vz*limit;
  const maxAcceleration=profile.acceleration*1.6;
  const inputAx=clamp(Number.isFinite(ax)?ax:(rawX-m.lastVx)/dt,-maxAcceleration,maxAcceleration);
  const inputAz=clamp(Number.isFinite(az)?az:(rawZ-m.lastVz)/dt,-maxAcceleration,maxAcceleration);
  m.lastVx=rawX;m.lastVz=rawZ;
  m.vx=damp(m.vx,rawX,profile.response*1.6,dt);m.vz=damp(m.vz,rawZ,profile.response*1.6,dt);
  m.ax=damp(m.ax,inputAx,profile.response,dt);m.az=damp(m.az,inputAz,profile.response,dt);
  const c=Math.cos(yaw),s=Math.sin(yaw);
  const side=clamp((c*m.vx-s*m.vz)/profile.speed,-1,1),forward=clamp((s*m.vx+c*m.vz)/profile.speed,-1,1);
  m.sideThrust=clamp((c*m.ax-s*m.az)/profile.acceleration,-1.25,1.25);
  m.forwardThrust=clamp((s*m.ax+c*m.az)/profile.acceleration,-1.25,1.25);
  const speed=clamp(Math.hypot(m.vx,m.vz)/profile.speed,0,1),effort=clamp(Math.hypot(m.ax,m.az)/profile.acceleration,0,1);
  const hold=1-clamp(brace,0,1)*.70;
  if(stunned&&!m.wasStunned){m.stagger=1;m.staggerX=forward;m.staggerZ=-side;if(Math.abs(m.staggerX)+Math.abs(m.staggerZ)<.08)m.staggerX=-.6;}
  m.wasStunned=stunned;m.stagger*=Math.exp(-12*dt);
  const targetPitch=clamp((forward*profile.pitch+m.forwardThrust*profile.thrustPitch)*hold+brace*.018-recoil*.105-impact*.032+(charge?.045:0)+m.stagger*m.staggerX*.07,-.16,.16);
  const targetRoll=clamp(-(side*profile.bank+m.sideThrust*profile.thrustBank)*hold+m.stagger*m.staggerZ*.06,-.145,.145);
  const pitch=settleSpring(m.pitch,m.pitchV,targetPitch,profile.response,dt),roll=settleSpring(m.roll,m.rollV,targetRoll,profile.response,dt);
  m.pitch=clamp(pitch.value,-.16,.16);m.pitchV=m.pitch===pitch.value?pitch.velocity:0;
  m.roll=clamp(roll.value,-.145,.145);m.rollV=m.roll===roll.value?roll.velocity:0;
  const bob=Math.sin(time*Math.PI*2*profile.hz+seed)*profile.bob*(1-speed*.8);
  const targetLift=Math.max(.012,profile.lift+bob+speed*.008-brace*.009-effort*.006-(recover?.006:0)-m.stagger*.007);
  const lift=settleSpring(m.lift,m.liftV,targetLift,profile.response*.8,dt);
  m.lift=Math.max(.012,lift.value);m.liftV=m.lift===lift.value?lift.velocity:0;
  m.thrust=damp(m.thrust,clamp(.24+speed*.28+effort*.38+(charge?.10:0)+brace*.10,0,1),profile.response,dt);
  return m;
}

// Art-room-only demonstration: bounded side translation, controlled acceleration,
// full stops. It never writes to the Simulation or creates new collision objects.
export function sampleArtGlide(time,amplitude,direction=1){
  const t=((time%5.2)+5.2)%5.2;
  const transition=(start,duration,a,b)=>{
    const u=clamp((t-start)/duration,0,1),k=u*u*(3-2*u),v=6*u*(1-u)/duration;
    return {offset:(a+(b-a)*k)*amplitude*direction,vx:(b-a)*v*amplitude*direction,vz:0};
  };
  if(t<.4)return {offset:0,vx:0,vz:0};
  if(t<1.1)return transition(.4,.7,0,1);
  if(t<1.65)return {offset:amplitude*direction,vx:0,vz:0};
  if(t<3.05)return transition(1.65,1.4,1,-1);
  if(t<3.6)return {offset:-amplitude*direction,vx:0,vz:0};
  if(t<4.3)return transition(3.6,.7,-1,0);
  return {offset:0,vx:0,vz:0};
}
