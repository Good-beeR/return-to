import { CFG } from './config.js';
import { clamp } from './math.js';
const C=CFG.hero;
const EPS=1e-8;
export function resetPortal(h){
  Object.assign(h,{charge:1,active:false,portalState:'ready',cooldown:0,rechargeDelay:0,needsRelease:false,fieldAge:0});
}
function overheat(h,emit){
  h.charge=0;h.active=false;h.cooldown=C.overheatTime;h.rechargeDelay=0;
  h.needsRelease=true;h.portalState='overheated';
  emit({t:'portalOverheat',hero:h.id,x:h.x,z:h.z});
}
export function closePortal(h,requireRelease=false){
  if(h.active)h.rechargeDelay=C.rechargeDelay;
  h.active=false;
  if(requireRelease)h.needsRelease=true;
  h.portalState=h.cooldown>0?'overheated':'recharging';
}
// All timers use simulation time. No input or renderer dependency.
export function updatePortal(h,held,dt,emit,{blocked=false,regenMultiplier=1}={}){
  if(!held)h.needsRelease=false;
  if(h.cooldown>0){
    if(held)h.needsRelease=true;
    h.cooldown=Math.max(0,h.cooldown-dt);
    if(h.cooldown<EPS)h.cooldown=0;
    h.charge=clamp(1-h.cooldown/C.overheatTime,0,1);
    h.active=false;h.portalState=h.cooldown>0?'overheated':h.needsRelease?'release':'ready';
    if(h.cooldown===0)emit({t:'portalReady',hero:h.id,x:h.x,z:h.z});
    return;
  }
  if(h.stun>0){closePortal(h,held);}
  // A maneuver inhibits reception without impersonating a physical key-up.
  // Existing release latches and the mandatory overheat clock stay authoritative.
  else if(blocked){closePortal(h);}
  else if(!held&&h.active){closePortal(h);}
  else if(held&&!h.active&&!h.needsRelease){
    if(h.charge+EPS<C.minActivation)h.needsRelease=true;
    else{h.active=true;h.fieldAge=0;h.portalState='active';h.squash=Math.max(h.squash,.5);emit({t:'deviceOn',hero:h.id,x:h.x,z:h.z});}
  }
  if(h.active){
    h.fieldAge=(h.fieldAge??0)+dt;
    h.charge=Math.max(0,h.charge-C.portalDrain*dt);
    if(h.charge<EPS)overheat(h,emit);
    return;
  }
  h.rechargeDelay=Math.max(0,h.rechargeDelay-dt);
  if(h.rechargeDelay<EPS){h.rechargeDelay=0;h.charge=clamp(h.charge+C.chargeRegen*regenMultiplier*dt,0,1);}
  h.portalState=h.needsRelease?'release':h.charge<1-EPS?'recharging':'ready';
}
export function spendPortal(h,kind,emit){
  // Price follows the physical payload, including returned/neutral shots and
  // excess interceptions into an occupied partner slot. A final interception
  // on positive energy completes before the empty field closes.
  h.charge=Math.max(0,h.charge-C.catchCosts[kind]);
  if(h.charge<EPS)overheat(h,emit);
}
