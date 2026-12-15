import { CFG } from './config.js';
import { norm, segCircle } from './math.js';
import { getEffectiveUpgrades } from './upgrades.js';

export const HERO_CHARACTERS=Object.freeze([
  Object.freeze({id:'atlas',ability:'phase_brake'}),
  Object.freeze({id:'vector',ability:'boost'})
]);

export function heroAbilityProfile(world,hero){
  const character=HERO_CHARACTERS.find(value=>value.id===hero.characterId)??HERO_CHARACTERS[hero.id];
  const id=character.ability,base=CFG.abilities[id],mods=getEffectiveUpgrades(world,hero);
  if(id==='phase_brake')return {...base,id,maxCharges:1,halfAngle:base.halfAngle*mods.atlasArcMultiplier,duration:base.duration*mods.atlasDurationMultiplier};
  return {...base,id,maxCharges:mods.vectorCharges,duration:base.duration*mods.vectorDurationMultiplier,
    speed:base.speed*mods.vectorDistanceMultiplier/mods.vectorDurationMultiplier};
}
export function resetHeroAbility(world,hero){
  hero.characterId??=HERO_CHARACTERS[hero.id].id;
  const p=heroAbilityProfile(world,hero);
  hero.ability={id:p.id,charges:p.maxCharges,maxCharges:p.maxCharges,cooldown:0,cooldownDuration:p.cooldown,
    activeT:0,activeDuration:0,dx:hero.dx,dz:hero.dz,speed:0,activation:0,pressed:false};
  hero.portalSuppressed=false;
  return hero.ability;
}
export function interruptHeroAbility(world,hero,reason='interrupted'){
  const a=hero.ability;if(!a||a.activeT<=0)return;
  a.activeT=0;
  world.ev({t:'abilityEnd',hero:hero.id,ability:a.id,activation:a.activation,x:hero.x,z:hero.z,reason});
}

function phaseBrakeImpulse(world,hero,profile){
  const ox=hero.x+hero.dx*CFG.hero.deviceOff,oz=hero.z+hero.dz*CFG.hero.deviceOff;
  let count=0;
  for(const p of world.projectiles){
    if(p.dead||p.brakeUsed||!['orb','bomb','barrel'].includes(p.kind))continue;
    const rx=p.x-ox,rz=p.z-oz,d=Math.hypot(rx,rz),speed=Math.hypot(p.vx,p.vz);
    if(speed<=1e-8||d>profile.range+p.radius||rx*p.vx+rz*p.vz>=-1e-8)continue;
    if(d>1e-8&&(rx*hero.dx+rz*hero.dz)/d<Math.cos(profile.halfAngle))continue;
    if(!world.losClear(ox,oz,p.x,p.z,.01))continue;
    const blocked=segCircle(ox,oz,rx,rz,0,world.core.x,world.core.z,world.core.radius);
    if(blocked!==null&&blocked<1-1e-8)continue;
    p.brakeUsed=true;p.brakeT=p.brakeDuration=profile.duration;p.brakeScale=profile.speedScale;
    p.vx*=profile.speedScale;p.vz*=profile.speedScale;count++;
    world.ev({t:'projectileBraked',hero:hero.id,projectileId:p.id,x:p.x,z:p.z,duration:p.brakeDuration,scale:p.brakeScale});
  }
  return count;
}

// The command is an edge, not another held portal button. The latch also
// protects direct Simulation users and duplicate commands until a neutral step.
export function updateHeroAbility(world,hero,command,dt){
  const a=hero.ability??resetHeroAbility(world,hero),pressed=!!command?.abilityPressed;
  const fresh=pressed&&!a.pressed;a.pressed=pressed;
  if(!world.isLive())return false;
  if(a.charges<a.maxCharges){
    a.cooldown-=dt;
    while(a.cooldown<=1e-9&&a.charges<a.maxCharges){
      a.charges++;
      a.cooldown=a.charges<a.maxCharges?a.cooldown+a.cooldownDuration:0;
    }
  }
  if(hero.stun>0){interruptHeroAbility(world,hero,'stun');return false;}
  if(fresh&&a.charges>0&&a.activeT<=0){
    const profile=heroAbilityProfile(world,hero);
    a.charges--;if(a.cooldown<=0)a.cooldown=a.cooldownDuration;
    a.activation++;a.activeDuration=profile.duration;
    let direction={x:hero.dx,z:hero.dz};
    if(a.id==='boost'&&Math.hypot(command.mx||0,command.mz||0)>.01)direction=norm(command.mx||0,command.mz||0);
    a.dx=direction.x;a.dz=direction.z;
    if(a.id==='boost'){a.activeT=profile.duration;a.speed=profile.speed;}
    const count=a.id==='phase_brake'?phaseBrakeImpulse(world,hero,profile):0;
    world.ev({t:'abilityUse',hero:hero.id,ability:a.id,activation:a.activation,x:hero.x,z:hero.z,
      dx:a.dx,dz:a.dz,duration:profile.duration,range:profile.range,halfAngle:profile.halfAngle,count});
  }
  return a.id==='boost'&&a.activeT>0;
}
export function finishHeroAbilityStep(world,hero,dt){
  const a=hero.ability;
  if(a?.id==='boost'&&a.activeT>0){
    a.activeT=Math.max(0,a.activeT-dt);
    if(a.activeT<=1e-9){a.activeT=0;world.ev({t:'abilityEnd',hero:hero.id,ability:a.id,activation:a.activation,x:hero.x,z:hero.z,reason:'complete'});}
  }
}
