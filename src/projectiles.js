import { CFG } from './config.js';
import { clamp, len, norm, segAABB, segCircle } from './math.js';
import { operationShieldContact } from './operation.js';
import { objectiveContacts, hitObjective } from './objectives.js';
import { movingBodyContact } from './locomotion.js';

const PROJECTILE_TIME_EPS = 1e-9;

// All contacts use seconds from the current common instant. Ties are stable:
// a portal first, then physical geometry, then a projectile clash, then a fuse.
const PROJECTILE_CONTACT_ORDER = {
  supportShield: -1, catch: 0, wall: 1, hero: 2, core: 3, enemy: 4, barrelEnemy: 4, pierceEnemy:4,
  objective: 4.5, pushBarrel: 5, clash: 6, fuse: 7, expired: 8, brakeEnd:9
};

function earlierProjectileEvent(a, b) {
  if (!b) return true;
  if (Math.abs(a.time - b.time) > PROJECTILE_TIME_EPS) return a.time < b.time;
  const rank = PROJECTILE_CONTACT_ORDER[a.kind] - PROJECTILE_CONTACT_ORDER[b.kind];
  if (rank) return rank < 0;
  if (a.p.id !== b.p.id) return a.p.id < b.p.id;
  return (a.other?.id ?? a.ref?.id ?? 0) < (b.other?.id ?? b.ref?.id ?? 0);
}

function nextProjectileContact(sim, p, dt, timers, timeOffset=0, heroMotions=null) {
  sim.updateOwnerClearance(p);
  const dx = p.vx * dt, dz = p.vz * dt;
  const circleHit = (x, z, radius) => sim.outboundContact(
    p, segCircle(p.x, p.z, dx, dz, p.radius, x, z, radius), p.x - x, p.z - z
  );
  let contact = null, failure = null;
  const consider = (fraction, kind, ref = null) => {
    if (fraction === null) return;
    const event = { time: clamp(fraction, 0, 1) * dt, kind, p, ref };
    if (earlierProjectileEvent(event, contact)) contact = event;
  };

  consider(operationShieldContact(sim,p,dt,timeOffset),'supportShield',sim.operation?.shield);
  for (const h of sim.heroes) {
    const fraction = sim.sectorT(p, h, dt);
    if (fraction === null) continue;
    const reason = sim.catchEligible(h, p);
    if (!reason) consider(fraction, 'catch', h);
    else if (reason !== 'inactive' && reason !== 'lock') {
      const candidate = { time: fraction * dt, hero: h, reason };
      if (!failure || candidate.time < failure.time) failure = candidate;
    }
  }
  for (const wall of sim.walls) {
    if (wall.broken) continue;
    consider(sim.outboundContact(
      p, segAABB(p.x, p.z, dx, dz, p.radius, wall),
      p.x - clamp(p.x, wall.x - wall.hw, wall.x + wall.hw),
      p.z - clamp(p.z, wall.z - wall.hd, wall.z + wall.hd)
    ), 'wall', wall);
  }
  for (const h of sim.heroes) {
    if(h.downed)continue;
    if (p.lastOwner === h.id && (!p.ownerCleared || sim.time < p.lockUntil)) continue;
    const motion=heroMotions?.get(h.id);
    consider(motion?movingBodyContact(p.x,p.z,p.vx,p.vz,p.radius,motion,CFG.hero.radius,dt,timeOffset):circleHit(h.x,h.z,CFG.hero.radius),'hero',h);
  }
  consider(circleHit(sim.core.x, sim.core.z, sim.core.radius), 'core', sim.core);
  if (p.faction === 'friendly' || p.faction === 'neutral') {
    for (const enemy of sim.enemies) {
      if (enemy.dead) continue;
      const piercing = p.kind === 'barrel' && p.faction === 'friendly';
      const orb=p.kind==='orb'&&p.faction==='friendly';
      if ((piercing||orb) && p.hitIds?.has(enemy.id)) continue;
      consider(circleHit(enemy.x, enemy.z, enemy.radius), piercing ? 'barrelEnemy' : orb&&p.pierceRemaining>0?'pierceEnemy':'enemy', enemy);
    }
  }
  for(const objective of objectiveContacts(sim,p,dt))consider(objective.fraction,'objective',objective.ref);
  if (p.kind !== 'barrel' && sim.barrel && !sim.barrel.inSlot) {
    consider(segCircle(p.x, p.z, dx, dz, p.radius,
      sim.barrel.x, sim.barrel.z, sim.barrel.radius), 'pushBarrel', sim.barrel);
  }
  if (timers && p.kind === 'bomb' && p.fuse <= dt + PROJECTILE_TIME_EPS) {
    consider(Math.max(0, p.fuse) / dt, 'fuse');
  }
  if (timers && p.faction === 'neutral' && p.life - p.age <= dt + PROJECTILE_TIME_EPS) {
    consider(Math.max(0, p.life - p.age) / dt, 'expired');
  }
  if(timers&&p.brakeScale<1&&p.brakeT<=dt+PROJECTILE_TIME_EPS)consider(Math.max(0,p.brakeT)/dt,'brakeEnd');
  return { contact, failure };
}

function projectilePairCanClash(a,b){
  if(a.volleyId!=null&&a.volleyId===b.volleyId&&(!a.siblingCleared||!b.siblingCleared)){
    // Two branches leave one emitter together. This one-way birth exception
    // ends after separation and never protects a later incoming return.
    if((a.x-b.x)*(a.vx-b.vx)+(a.z-b.z)*(a.vz-b.vz)>=-1e-10)return false;
  }
  return true;
}
function restoreProjectileSpeed(p){
  if(p.brakeScale<1){p.vx/=p.brakeScale;p.vz/=p.brakeScale;}
  p.brakeT=0;p.brakeScale=1;
}
function advanceProjectileProbe(p,time){
  p.x+=p.vx*time;p.z+=p.vz*time;p.age+=time;
  if(p.kind==='bomb')p.fuse=Math.max(0,p.fuse-time);
  if(p.brakeScale<1)p.brakeT=Math.max(0,p.brakeT-time);
}
function traceProjectileWorld(sim,p,dt){
  const probe={...p,hitIds:new Set(p.hitIds??[])};let elapsed=0;
  for(let event=0;event<sim.enemies.length+3;event++){
    const contact=nextProjectileContact(sim,probe,Math.max(PROJECTILE_TIME_EPS,dt-elapsed),true,elapsed).contact;
    if(!contact)return null;
    const piercing=contact.kind==='pierceEnemy'||contact.kind==='barrelEnemy';
    if(contact.kind!=='brakeEnd'&&!piercing)return {...contact,time:elapsed+contact.time};
    advanceProjectileProbe(probe,contact.time);elapsed+=contact.time;
    if(piercing){
      if(sim.shieldBlocks(contact.ref,probe.x-probe.vx*.1,probe.z-probe.vz*.1))return {...contact,time:elapsed};
      probe.hitIds.add(contact.ref.id);
      if(contact.kind==='pierceEnemy')probe.pierceRemaining--;
    }else restoreProjectileSpeed(probe);
    if(elapsed>=dt-PROJECTILE_TIME_EPS)return null;
  }
  return null;
}
export function traceProjectilePairContact(a,b,dt){
  const first={...a},second={...b};let elapsed=0;
  for(let segment=0;segment<3&&elapsed<dt-PROJECTILE_TIME_EPS;segment++){
    if(first.brakeScale<1&&first.brakeT<=PROJECTILE_TIME_EPS)restoreProjectileSpeed(first);
    if(second.brakeScale<1&&second.brakeT<=PROJECTILE_TIME_EPS)restoreProjectileSpeed(second);
    const span=Math.min(dt-elapsed,first.brakeScale<1?first.brakeT:Infinity,second.brakeScale<1?second.brakeT:Infinity);
    const hit=segCircle(first.x,first.z,(first.vx-second.vx)*span,(first.vz-second.vz)*span,first.radius,second.x,second.z,second.radius);
    if(hit!==null)return elapsed+span*hit;
    advanceProjectileProbe(first,span);advanceProjectileProbe(second,span);elapsed+=span;
  }
  return null;
}

// A preview may query a future collision, but must never clear the real
// projectile's owner exception or emit failed catches while doing so.
export function traceProjectileContact(sim, p, dt) {
  if (p.dead || dt <= 0) return null;
  const probe = { ...p };
  let first = traceProjectileWorld(sim,probe,dt);
  for (const other of sim.projectiles) {
    if (other.dead || other.id === p.id||!projectilePairCanClash(p,other)) continue;
    const time=traceProjectilePairContact(p,other,dt);
    if (time === null) continue;
    const candidate = { time, kind: 'clash', p: probe, other };
    if (!earlierProjectileEvent(candidate, first)) continue;
    const otherStop = traceProjectileWorld(sim,other,Math.max(candidate.time,PROJECTILE_TIME_EPS));
    if (otherStop && earlierProjectileEvent(otherStop, candidate)) continue;
    first = candidate;
  }
  return first;
}

function resolveProjectileWorldContact(sim, event) {
  const { p, kind, ref } = event, x = p.x, z = p.z;
  if(kind==='brakeEnd'){
    restoreProjectileSpeed(p);sim.ev({t:'projectileBrakeEnd',projectileId:p.id,x,z});return;
  }
  if (kind === 'catch') {
    sim.doCatch(ref, p);
    return;
  }
  const mult = 1 + CFG.combo.per * p.combo;
  if(kind==='pierceEnemy'){
    p.hitIds.add(ref.id);
    const dealt=sim.damageEnemy(ref,p.baseDamage*mult,x-p.vx*.1,z-p.vz*.1,{kind:p.kind,faction:p.faction,hero:p.lastOwner});
    if(dealt>0){p.pierceRemaining--;sim.ev({t:'orbPierce',x,z,enemy:ref.id,projectileId:p.id});}
    else p.dead=true;
    return;
  }
  if (kind === 'barrelEnemy') {
    p.hitIds.add(ref.id);
    const dealt = sim.damageEnemy(ref, p.baseDamage * mult,
      x - p.vx * .1, z - p.vz * .1, { kind: 'barrel', faction: p.faction, hero: p.lastOwner });
    if (!dealt) {
      p.dead = true;
      sim.settleBarrel(p, x, z);
      return;
    }
    if (ref.type !== 'shield') {
      ref.kx += p.vx * .14;
      ref.kz += p.vz * .14;
    }
    sim.ev({ t: 'barrelHit', x: ref.x, z: ref.z });
    return;
  }
  p.dead = true;
  if (kind === 'supportShield') {
    if(sim.operation?.shield)sim.operation.shield.hits=(sim.operation.shield.hits??0)+1;
    if(p.kind==='barrel')sim.settleBarrel(p,x,z);
    sim.ev({t:'shieldHit',x,z,kind:p.kind,faction:p.faction});
  } else if (kind === 'objective') {
    hitObjective(sim,p,ref);
    if(p.kind==='bomb')sim.explodeProjectile(p);
    else if(p.kind==='barrel')sim.settleBarrel(p,x,z);
    else sim.ev({t:'fizzle',x,z,kind:p.kind,faction:p.faction});
  } else if (kind === 'fuse') {
    sim.explodeProjectile(p);
  } else if (kind === 'expired') {
    sim.ev({ t: 'fizzle', x, z, kind: p.kind, faction: p.faction });
  } else if (kind === 'wall') {
    if (p.kind === 'bomb') sim.explodeProjectile(p);
    else if (p.kind === 'barrel') {
      if (ref.breakable) {
        ref.broken = true;
        p.dead = false;
        p.vx *= .6;
        p.vz *= .6;
        sim.ev({ t: 'wallBreak', x: ref.x, z: ref.z });
      } else sim.settleBarrel(p, x, z);
    } else sim.ev({ t: 'fizzle', x, z, kind: p.kind, faction: p.faction });
  } else if (kind === 'hero') {
    if (p.kind === 'bomb') sim.explodeProjectile(p);
    else {
      sim.stunHero(ref, x - p.vx * .1, z - p.vz * .1,
        p.kind === 'barrel' ? 1.25 : 1, p.teamDamage * mult, p.faction);
      if (p.kind === 'barrel') sim.settleBarrel(p, x, z);
      else sim.ev({ t: 'fizzle', x, z, kind: p.kind, faction: p.faction });
    }
  } else if (kind === 'core') {
    if (p.kind === 'bomb') sim.explodeProjectile(p);
    else {
      sim.damageCore(p.coreDamage * mult, x, z, p.faction);
      if (p.kind === 'barrel') sim.settleBarrel(p, x, z);
      else sim.ev({ t: 'fizzle', x, z, kind: p.kind, faction: p.faction });
    }
  } else if (kind === 'enemy') {
    if (p.kind === 'bomb') sim.explodeProjectile(p);
    else sim.damageEnemy(ref, p.baseDamage * mult, x - p.vx * .1, z - p.vz * .1,
      { kind: p.kind, faction: p.faction, hero: p.lastOwner });
  } else if (kind === 'pushBarrel') {
    if (p.kind === 'bomb') sim.explodeProjectile(p);
    else {
      const direction = norm(p.vx, p.vz);
      ref.vx += direction.x * 3;
      ref.vz += direction.z * 3;
      sim.ev({ t: 'barrelPush', x: ref.x, z: ref.z });
      sim.ev({ t: 'fizzle', x, z, kind: p.kind, faction: p.faction });
    }
  }
}

function resolveProjectileClash(sim, a, b) {
  a.dead = b.dead = true;
  const radius = a.radius + b.radius;
  const x = (a.x * b.radius + b.x * a.radius) / radius;
  const z = (a.z * b.radius + b.z * a.radius) / radius;
  // A flying container is a physical arena resource, not expendable ammunition.
  for (const p of [a, b]) if (p.kind === 'barrel') sim.settleBarrel(p, p.x, p.z);
  sim.ev({
    t: 'projectileClash', x, z,
    projectileIds: [a.id, b.id], kinds: [a.kind, b.kind],
    factions: [a.faction, b.faction],
    counter: (a.faction === 'friendly') !== (b.faction === 'friendly')
  });
}

/**
 * Advance every projectile on one shared timeline. Re-query after each event:
 * a wall can break, a portal can close, a shield can die or a bomb can shorten
 * another fuse. Checking only end positions would miss fast counter-shots;
 * resolving all pairs before walls could cancel a shot through an obstacle.
 *
 * The optional subset keeps updateProjectile(p, dt) useful for isolated tests.
 */
export function stepProjectiles(sim, dt, projectiles = sim.projectiles, options = {}) {
  if (dt <= PROJECTILE_TIME_EPS || !sim.isLive()) return;
  const timers = options.timers !== false;
  const moving = projectiles.filter(p => !p.dead).sort((a, b) => a.id - b.id);
  if (options.remember !== false) {
    for (const p of moving) { p.px = p.x; p.pz = p.z; }
  }
  let remaining = dt;
  // Each event removes a projectile, breaks a wall, marks one piercing hit or
  // finishes the single nonstacking brake effect for that projectile.
  // Therefore this finite bound cannot be reached by a valid contact sequence.
  let budget = 1 + moving.length * (sim.walls.length + sim.enemies.length + 5);
  while (budget-- > 0 && sim.isLive()) {
    const live = moving.filter(p => !p.dead);
    if (!live.length) break;
    // Resolve every contact at the final instant too. A tiny query tolerance
    // avoids missing an equal-time contact to round-off, without moving time.
    const horizon = Math.max(remaining, PROJECTILE_TIME_EPS);
    let next = null;
    const failures = [];
    for (const p of live) {
      const candidate = nextProjectileContact(sim, p, horizon, timers, dt-remaining,options.heroMotions);
      if (candidate.contact && earlierProjectileEvent(candidate.contact, next)) next = candidate.contact;
      if (candidate.failure) failures.push(candidate.failure);
    }
    for (let i = 0; i < live.length; i++) {
      const a = live[i];
      for (let j = i + 1; j < live.length; j++) {
        const b = live[j];
        if(!projectilePairCanClash(a,b))continue;
        const fraction = segCircle(a.x, a.z,
          (a.vx - b.vx) * horizon, (a.vz - b.vz) * horizon,
          a.radius, b.x, b.z, b.radius);
        if (fraction === null) continue;
        const candidate = { time: fraction * horizon, kind: 'clash', p: a, other: b };
        if (earlierProjectileEvent(candidate, next)) next = candidate;
      }
    }
    const travel = next ? Math.min(remaining, Math.max(0, next.time)) : remaining;
    for (const failure of failures) {
      if (failure.time <= travel + PROJECTILE_TIME_EPS) sim.failCatch(failure.hero, failure.reason);
    }
    for (const p of live) {
      p.x += p.vx * travel;
      p.z += p.vz * travel;
      p.spin += len(p.vx, p.vz) * travel * 2;
      if (timers) {
        p.age += travel;
        if (p.kind === 'bomb') p.fuse = Math.max(0, p.fuse - travel);
        if(p.brakeScale<1)p.brakeT=Math.max(0,p.brakeT-travel);
      }
      sim.updateOwnerClearance(p);
    }
    for(const p of live)if(p.volleyId!=null&&!p.siblingCleared){
      const sibling=live.find(other=>other!==p&&other.volleyId===p.volleyId);
      if(!sibling||len(p.x-sibling.x,p.z-sibling.z)>p.radius+sibling.radius+1e-8)p.siblingCleared=true;
    }
    remaining = Math.max(0, remaining - travel);
    if (!next) break;
    sim.projectileElapsed=dt-remaining;
    if (next.kind === 'clash') resolveProjectileClash(sim, next.p, next.other);
    else resolveProjectileWorldContact(sim, next);
  }
  sim.projectileElapsed=null;
}

