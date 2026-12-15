import { CFG } from './config.js';
import { clamp, len, rotToward, segCircle } from './math.js';
import { hasSharedUpgrade, RETURN_UPGRADE_TUNING } from './upgrades.js';
import { returnedShotSpecs } from './aim.js';
import { closePortal } from './portal.js';

// Configurations are public tuning, while drive and portal state remains on
// the same heroes that already travel in a snapshot.
export const RIG_TUNING=Object.freeze({
  tracks:Object.freeze({speed:4.15,catchSpeed:.90,acceleration:32,braking:66,turnAcceleration:54,yawRate:2.4,reverse:.78}),
  hover:Object.freeze({speed:4.6,catchSpeed:.70,acceleration:58,braking:26,turnAcceleration:51}),
  relayWindow:.35,capacitorTime:4.5,loadRadius:2.4,sentryDelay:.6
});

export function rigDrive(sim,h){
  const drive=sim.run?.act===1&&sim.run.loadout?.drive?.[h.id];
  return drive==='tracks'||drive==='hover'?drive:'standard';
}
export function rigPortal(sim,h){
  return sim.run?.act===1?sim.run.loadout?.portal?.[h.id]??null:null;
}

// Interpret the left stick once. Steering must rotate the chassis even when
// stationary, and both normal movement and a boost use its world direction.
export function steerRig(h,cmd,dt){
  const profile=RIG_TUNING.tracks;
  const steer=clamp(cmd.mx||0,-1,1),throttle=clamp(-(cmd.mz||0),-1,1);
  const old=h.chassisYaw??Math.atan2(h.dx,h.dz);
  h.prevChassisYaw=old;
  h.chassisYaw=old-steer*profile.yawRate*dt;
  const forward=throttle<0?throttle*profile.reverse:throttle;
  return {...cmd,mx:Math.sin(h.chassisYaw)*forward,mz:Math.cos(h.chassisYaw)*forward,steering:steer};
}

function armedCollector(sim){
  return sim.run?.act===1&&hasSharedUpgrade(sim,'sentry');
}
export function canLoadSentry(sim,seat){
  const h=sim.heroes[seat],op=sim.operation;
  if(!h||!armedCollector(sim)||sim.phase!=='combat'||op?.phase!=='working'||op.sentry?.slot)return false;
  if(h.downed||h.stun>0||h.controlBlocked||h.pendingRelease||h.slot?.kind!=='orb')return false;
  return len(h.x-sim.core.x,h.z-sim.core.z)<=RIG_TUNING.loadRadius+1e-8&&
    sim.losClear(h.x,h.z,sim.core.x,sim.core.z,.04);
}

function feedSentry(sim,gun,edges){
  for(const edge of edges){
    if(!edge.interact||!canLoadSentry(sim,edge.seat))continue;
    // The operation owns precedence (e.g. a nearby relay). Consume only its
    // accepted sentry edge, so a press cannot also operate the other device.
    const action=sim.getOperationAction(edge.seat,true);
    if(!action.canInteract||action.interaction!=='sentry')continue;
    edge.interact=false;
    const h=sim.heroes[edge.seat];
    gun.slot=h.slot;gun.owner=h.id;gun.armT=RIG_TUNING.sentryDelay;
    h.slot=null;h.releaseT=h.chargeReadyT=0;h.pendingRelease=h.chargeWarned=false;
    closePortal(h,h.actionHeld);
    sim.ev({t:'sentryLoad',hero:h.id,x:sim.core.x,z:sim.core.z,dx:gun.dx,dz:gun.dz});
    return true;
  }
  return false;
}

// Protect both pilots on the complete outgoing line, including behind a
// pierced enemy. This is a decision at fire time only. Once launched these
// are ordinary returned orbs and can still be intercepted or walked into.
function sentryLineClear(sim,shot){
  const {core}=sim,level=sim.getLevel(),range=2*Math.hypot(level.hx,level.hz);
  const muzzle=core.radius+CFG.proj.orbR+.001;
  if(!sim.losClear(core.x,core.z,core.x+shot.dx*muzzle,core.z+shot.dz*muzzle,CFG.proj.orbR))return false;
  const dx=shot.dx*range,dz=shot.dz*range;
  return !sim.heroes.some(h=>!h.downed&&segCircle(core.x,core.z,dx,dz,CFG.proj.orbR,h.x,h.z,CFG.hero.radius)!==null);
}

function sentrySolution(sim,gun){
  const {core}=sim;
  const split=!gun.slot.splitBranch&&hasSharedUpgrade(sim,'splitter');
  // With a splitter, put one of the two real branches on target. Aiming
  // straight down the bisector would miss even a stationary distant enemy.
  const offsets=split?[RETURN_UPGRADE_TUNING.splitAngle,-RETURN_UPGRADE_TUNING.splitAngle]:[0];
  let best=null;
  for(const e of sim.enemies){
    if(e.dead)continue;
    const x=e.x-core.x,z=e.z-core.z,d=len(x,z);
    if(d<1e-8||d>=(best?.d??Infinity)||!sim.losClear(core.x,core.z,e.x,e.z,CFG.proj.orbR))continue;
    const barrel=sim.barrel;
    if(barrel&&!barrel.inSlot&&segCircle(core.x,core.z,x,z,CFG.proj.orbR,barrel.x,barrel.z,CFG.barrel.radius)!==null)continue;
    for(const offset of offsets){
      const a=Math.atan2(z,x)+offset,dx=Math.cos(a),dz=Math.sin(a);
      const specs=returnedShotSpecs(sim,gun,{dx,dz,assisted:false});
      if(specs.every(s=>sentryLineClear(sim,s))){best={d,dx,dz,specs};break;}
    }
  }
  return best;
}

export function stepSentry(sim,edges,dt){
  const op=sim.operation;
  if(!op||!armedCollector(sim)||!sim.isLive())return;
  const gun=op.sentry??={slot:null,owner:null,dx:sim.core.dx,dz:sim.core.dz,armT:0,flash:0};
  gun.flash=Math.max(0,gun.flash-dt*6);
  if(!gun.slot&&!feedSentry(sim,gun,edges))return;
  gun.armT=Math.max(0,gun.armT-dt);
  const solution=sentrySolution(sim,gun);
  if(!solution)return;
  const d=rotToward(gun.dx,gun.dz,solution.dx,solution.dz,6*dt);
  gun.dx=d.x;gun.dz=d.z;
  const {dx,dz,specs}=solution;
  if(gun.armT>1e-8||dx*gun.dx+dz*gun.dz<1-1e-8||sim.projectiles.length+specs.length>CFG.proj.maxProj)return;
  const volleyId=specs.length>1?sim.nextId:null;
  for(const spec of specs){
    const offset=sim.core.radius+CFG.proj.orbR+.001;
    sim.addProjectile({...spec,faction:'friendly',volleyId,
      x:sim.core.x+spec.dx*offset,z:sim.core.z+spec.dz*offset,
      vx:spec.dx*spec.speed,vz:spec.dz*spec.speed});
  }
  gun.slot=null;gun.flash=1;sim.stats.redirects++;
  sim.ev({t:'sentryFire',hero:gun.owner,x:sim.core.x,z:sim.core.z,dx,dz});
}
