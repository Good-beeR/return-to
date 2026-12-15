import assert from 'node:assert/strict';
import { CFG } from '../src/config.js';
import { Simulation } from './support/combat-simulation.mjs';

// Counter-fire must intersect at one shared instant, and never reach through
// an earlier wall, body, catch or expired fuse. Keep unrelated movement still.
const projectileCases = [];
const projectileTest = (name, fn) => projectileCases.push({ name, fn });
const projectileNear = (actual, expected, message) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, message ?? (actual + ' != ' + expected));
const projectileClashes = sim => sim.events.filter(event => event.t === 'projectileClash');
const projectileExplosions = sim => sim.events.filter(event => event.t === 'explosion');

function projectileFixture() {
  const sim = new Simulation(913);
  sim.walls = []; sim.enemies = []; sim.projectiles = []; sim.spawnQueue = [];
  sim.barrel = null; sim.emitter = null; sim.events = []; sim.phase = 'combat';
  sim.tutorial = null;
  sim.core.x = 50; sim.core.z = 50;
  for (const hero of sim.heroes) Object.assign(hero, {
    x: -50 - hero.id * 3, z: 50, active: false, slot: null,
    stun: 0, immunity: 0, charge: 1, cooldown: 0, dx: 1, dz: 0
  });
  return sim;
}

function projectileShot(sim, overrides = {}) {
  return sim.addProjectile({
    kind: 'orb', faction: 'hostile', x: -1, z: 0, vx: 240, vz: 0,
    baseDamage: CFG.proj.orbDmg, ...overrides
  });
}

projectileTest('Fast head-on shots meet between frames and cancel without damage', () => {
  const sim = projectileFixture();
  const a = projectileShot(sim);
  const b = projectileShot(sim, { faction: 'friendly', x: 1, vx: -240 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(a.dead && b.dead);
  projectileNear(a.x, -CFG.proj.orbR);
  projectileNear(b.x, CFG.proj.orbR);
  assert.equal(projectileClashes(sim).length, 1);
  assert.equal(projectileClashes(sim)[0].counter, true);
  for (const h of sim.heroes) projectileNear(h.hp, h.maxHp);
});

projectileTest('Perpendicular shots cancel at their common contact time', () => {
  const sim = projectileFixture();
  const a = projectileShot(sim, { x: -2 });
  const b = projectileShot(sim, { x: 0, z: -2, vx: 0, vz: 240 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(a.dead && b.dead);
  projectileNear(Math.hypot(a.x - b.x, a.z - b.z), a.radius + b.radius);
  assert.equal(projectileClashes(sim).length, 1);
});

projectileTest('Paths crossing at different times do not cancel', () => {
  const sim = projectileFixture();
  const a = projectileShot(sim, { x: -2 });
  const b = projectileShot(sim, { x: 0, z: -1, vx: 0, vz: 240 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(!a.dead && !b.dead);
  assert.equal(projectileClashes(sim).length, 0);
});

projectileTest('Close parallel lanes preserve a near miss', () => {
  const sim = projectileFixture();
  const a = projectileShot(sim, { z: -.2 });
  const b = projectileShot(sim, { x: 1, z: .2, vx: -240 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(!a.dead && !b.dead);
  assert.equal(projectileClashes(sim).length, 0);
});

for (const faction of ['hostile', 'friendly', 'neutral']) {
  projectileTest('Same-faction ' + faction + ' shots also cancel', () => {
    const sim = projectileFixture();
    const a = projectileShot(sim, { faction });
    const b = projectileShot(sim, { faction, x: 1, vx: -240 });
    sim.updateProjectiles(CFG.dt);
    assert.ok(a.dead && b.dead);
    assert.equal(projectileClashes(sim).length, 1);
    assert.equal(projectileClashes(sim)[0].counter, false);
  });
}

projectileTest('A return leaving its owner can intercept an incoming shot before the body', () => {
  const sim = projectileFixture(), hero = sim.heroes[0];
  hero.x = 0; hero.z = 0;
  const a = projectileShot(sim, { x: -2 });
  const b = projectileShot(sim, {
    faction: 'friendly', x: 0, vx: -240, lastOwner: hero.id, ownerCleared: false
  });
  sim.updateProjectiles(CFG.dt);
  assert.ok(a.dead && b.dead && b.ownerCleared);
  for (const h of sim.heroes) projectileNear(h.hp, h.maxHp);
  assert.equal(hero.stun, 0);
  assert.equal(projectileClashes(sim).length, 1);
});

projectileTest('A just-released shot does not re-hit its owner inside the launch grace', () => {
  const sim = projectileFixture(), hero = sim.heroes[0];
  Object.assign(hero, { x: 0, z: 0 });
  sim.time = .2;
  const p = projectileShot(sim, { faction: 'friendly', x: 1, vx: -60,
    lastOwner: hero.id, ownerCleared: true, lockUntil: CFG.proj.selfLock });
  sim.updateProjectiles(CFG.dt);
  assert.equal(p.dead, false);
  assert.equal(hero.stun, 0);
  for (const h of sim.heroes) assert.equal(h.hp, h.maxHp);
});

projectileTest('A returned shot can hit its owner after launch grace has expired', () => {
  const sim = projectileFixture(), hero = sim.heroes[0];
  Object.assign(hero, { x: 0, z: 0 });
  sim.time = CFG.proj.selfLock + .01;
  const p = projectileShot(sim, { faction: 'friendly', x: 1, vx: -60,
    lastOwner: hero.id, ownerCleared: true, lockUntil: CFG.proj.selfLock });
  sim.updateProjectiles(CFG.dt);
  assert.equal(p.dead, true);
  assert.ok(hero.stun > 0);
  assert.equal(hero.hp, hero.maxHp - CFG.team.orbDamage);
});

projectileTest('Launch grace never protects the teammate in front of the shooter', () => {
  const sim = projectileFixture(), hero = sim.heroes[0], partner = sim.heroes[1];
  Object.assign(hero, { x: 0, z: 0 });
  Object.assign(partner, { x: 1.5, z: 0 });
  sim.time = .2;
  const p = projectileShot(sim, { faction: 'friendly', x: .8, vx: 60,
    lastOwner: hero.id, ownerCleared: true, lockUntil: CFG.proj.selfLock });
  sim.updateProjectiles(CFG.dt);
  assert.equal(p.dead, true);
  assert.ok(partner.stun > 0);
  assert.equal(hero.stun, 0);
  assert.equal(partner.hp, partner.maxHp - CFG.team.orbDamage);
  assert.equal(hero.hp, hero.maxHp);
});

projectileTest('An earlier body hit cannot be canceled retroactively', () => {
  const sim = projectileFixture(), hero = sim.heroes[0];
  hero.x = -1; hero.z = 0;
  const a = projectileShot(sim, { x: -2 });
  const b = projectileShot(sim, { faction: 'friendly', x: 2, vx: -240 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(a.dead && hero.stun > 0);
  assert.equal(hero.hp, hero.maxHp - CFG.team.orbDamage);
  assert.equal(projectileClashes(sim).length, 0);
  assert.ok(b.dead, 'The return also stops at the body even during its immunity window');
});

projectileTest('A separating wall blocks both shots before their predicted meeting', () => {
  const sim = projectileFixture();
  sim.walls.push({ id: 100, x: 0, z: 0, hw: .1, hd: 1, broken: false });
  const a = projectileShot(sim);
  const b = projectileShot(sim, { x: 1, vx: -240 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(a.dead && b.dead);
  projectileNear(a.x, -.1 - a.radius);
  projectileNear(b.x, .1 + b.radius);
  assert.equal(projectileClashes(sim).length, 0);
});

projectileTest('A meeting before the wall cancels both shots and never hits that wall', () => {
  const sim = projectileFixture();
  sim.walls.push({ id: 101, x: 2, z: 0, hw: .1, hd: 1, broken: false });
  const a = projectileShot(sim);
  const b = projectileShot(sim, { x: 1, vx: -240 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(a.dead && b.dead);
  assert.equal(projectileClashes(sim).length, 1);
  assert.equal(sim.events.filter(event => event.t === 'fizzle').length, 0);
});

projectileTest('A portal capture before the meeting transfers the shot instead of canceling it', () => {
  const sim = projectileFixture(), catcher = sim.heroes[0];
  Object.assign(catcher, { x: 0, z: 1, dx: -1, dz: 0, active: true });
  const a = projectileShot(sim, { x: -3 });
  const b = projectileShot(sim, { faction: 'friendly', x: 1, vx: -240 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(a.dead && !b.dead && sim.heroes[1].slot);
  assert.equal(sim.stats.catches, 1);
  assert.equal(projectileClashes(sim).length, 0);
});

projectileTest('A meeting before a portal leaves no shot available to capture', () => {
  const sim = projectileFixture(), catcher = sim.heroes[0];
  Object.assign(catcher, { x: 0, z: 1, dx: -1, dz: 0, active: true });
  const a = projectileShot(sim, { x: -4 });
  const b = projectileShot(sim, { faction: 'friendly', x: -2.5, vx: -240 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(a.dead && b.dead);
  assert.equal(sim.stats.catches, 0);
  assert.equal(projectileClashes(sim).length, 1);
});

projectileTest('A bomb canceled before fuse expiry does not explode or damage a nearby hero', () => {
  const sim = projectileFixture();
  Object.assign(sim.heroes[0], { x: 0, z: 1 });
  const a = projectileShot(sim, { kind: 'bomb', fuse: .014 });
  const b = projectileShot(sim, { faction: 'friendly', x: 1, vx: -240 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(a.dead && b.dead);
  assert.equal(projectileClashes(sim).length, 1);
  assert.equal(projectileExplosions(sim).length, 0);
  for (const h of sim.heroes) projectileNear(h.hp, h.maxHp);
});

projectileTest('Two bombs cancel without chain detonation or shortening another fuse', () => {
  const sim = projectileFixture();
  const a = projectileShot(sim, { kind: 'bomb', fuse: .014 });
  const b = projectileShot(sim, { kind: 'bomb', faction: 'friendly', x: 1, vx: -240, fuse: .014 });
  const nearby = projectileShot(sim, { kind: 'bomb', x: 0, z: 1, vx: 0, fuse: 2 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(a.dead && b.dead && !nearby.dead);
  projectileNear(nearby.fuse, 2 - CFG.dt);
  assert.equal(projectileClashes(sim).length, 1);
  assert.equal(projectileExplosions(sim).length, 0);
});

projectileTest('A fuse that expires before a meeting explodes at the correct flight position', () => {
  const sim = projectileFixture();
  const a = projectileShot(sim, { kind: 'bomb', vx: 120, fuse: .001 });
  const b = projectileShot(sim, { faction: 'friendly', x: 1, vx: -120 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(a.dead && !b.dead);
  projectileNear(a.x, -.88);
  assert.equal(projectileExplosions(sim).length, 1);
  projectileNear(projectileExplosions(sim)[0].x, -.88);
  assert.equal(projectileClashes(sim).length, 0);
});

projectileTest('Neutral lifetime expiry before a meeting removes only the expired shot', () => {
  const sim = projectileFixture();
  const a = projectileShot(sim, { faction: 'neutral', vx: 120, life: .001 });
  const b = projectileShot(sim, { x: 1, vx: -120 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(a.dead && !b.dead);
  projectileNear(a.x, -.88);
  assert.equal(projectileClashes(sim).length, 0);
});

projectileTest('A flying container stops at the clash and remains a physical arena resource', () => {
  const sim = projectileFixture();
  sim.barrel = { inSlot: true };
  const a = projectileShot(sim, { kind: 'barrel', faction: 'friendly' });
  const b = projectileShot(sim, { x: 1, vx: -240 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(a.dead && b.dead && sim.barrel && !sim.barrel.inSlot);
  projectileNear(sim.barrel.x, a.x - .035);
  projectileNear(sim.barrel.vx, 0);
  projectileNear(sim.barrel.vz, 0);
  assert.equal(projectileClashes(sim).length, 1);
});

projectileTest('A container breaking a wall uses its new velocity for a later clash', () => {
  const sim = projectileFixture();
  sim.barrel = { inSlot: true };
  sim.walls.push({ id: 102, x: 0, z: 0, hw: .1, hd: 1, broken: false, breakable: true });
  const a = projectileShot(sim, { kind: 'barrel', faction: 'friendly', x: -2 });
  const b = projectileShot(sim, { x: 3, vx: -120 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(sim.walls[0].broken && a.dead && b.dead && !sim.barrel.inSlot);
  projectileNear(a.vx, 144);
  assert.equal(projectileClashes(sim).length, 1);
  assert.ok(sim.events.findIndex(event => event.t === 'wallBreak') <
    sim.events.findIndex(event => event.t === 'projectileClash'));
});

projectileTest('A container damages only the pierced enemy before the clash', () => {
  const sim = projectileFixture();
  const before = sim.addEnemy('shooter', -2, 0);
  const after = sim.addEnemy('shooter', 3, 0);
  sim.barrel = { inSlot: true };
  const a = projectileShot(sim, {
    kind: 'barrel', faction: 'friendly', x: -4, vx: 480, baseDamage: CFG.proj.barrelDmg
  });
  const b = projectileShot(sim, { x: 2, vx: -240 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(before.dead && a.dead && b.dead && !sim.barrel.inSlot);
  projectileNear(after.hp, after.maxHp);
  assert.equal(projectileClashes(sim).length, 1);
});

projectileTest('A closed shield stops a container before a later potential clash', () => {
  const sim = projectileFixture(), shield = sim.addEnemy('shield', 0, 0);
  shield.dx = -1; shield.dz = 0; shield.open = false;
  sim.barrel = { inSlot: true };
  const a = projectileShot(sim, { kind: 'barrel', faction: 'friendly', x: -2 });
  projectileShot(sim, { x: 3, vx: -120 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(a.dead && !sim.barrel.inSlot);
  projectileNear(shield.hp, shield.maxHp);
  assert.equal(projectileClashes(sim).length, 0);
});

projectileTest('Simultaneous encounters use stable IDs regardless of array order', () => {
  const run = reverse => {
    const sim = projectileFixture();
    projectileShot(sim, { x: 0, z: 0, vx: 0 });
    projectileShot(sim, { x: -1, z: 0, vx: 120 });
    projectileShot(sim, { x: 1, z: 0, vx: -120 });
    if (reverse) sim.projectiles.reverse();
    sim.updateProjectiles(CFG.dt);
    return {
      shots: sim.projectiles.map(p => ({ id: p.id, x: p.x, z: p.z, dead: p.dead }))
        .sort((a, b) => a.id - b.id),
      clashes: projectileClashes(sim)
    };
  };
  assert.deepEqual(run(false), run(true));
});

projectileTest('A full step and two half steps give the same collision position and age', () => {
  const run = split => {
    const sim = projectileFixture();
    const a = projectileShot(sim, { vx: 80 });
    const b = projectileShot(sim, { x: 1, vx: -80 });
    for (let i = 0; i < split; i++) sim.updateProjectiles(CFG.dt / split);
    return { a, b, clashes: projectileClashes(sim) };
  };
  const full = run(1), halves = run(2);
  assert.ok(full.a.dead && full.b.dead && halves.a.dead && halves.b.dead);
  projectileNear(full.a.x, halves.a.x); projectileNear(full.b.x, halves.b.x);
  projectileNear(full.a.age, halves.a.age); projectileNear(full.b.age, halves.b.age);
  assert.equal(full.clashes.length, halves.clashes.length);
});

projectileTest('A zero-time update cannot move a shot or consume a fuse', () => {
  const sim = projectileFixture(), p = projectileShot(sim, { kind: 'bomb', fuse: 1 });
  sim.updateProjectiles(0);
  projectileNear(p.x, -1); projectileNear(p.fuse, 1); projectileNear(p.age, 0);
  assert.equal(sim.events.length, 0);
});

projectileTest('A dead projectile waiting for pool cleanup cannot consume a live counter-shot', () => {
  const sim = projectileFixture();
  const removed = projectileShot(sim, { x: -.6, vx: 0 });
  removed.dead = true;
  const a = projectileShot(sim);
  const b = projectileShot(sim, { faction: 'friendly', x: 1, vx: -240 });
  sim.updateProjectiles(CFG.dt);
  assert.ok(a.dead && b.dead);
  assert.equal(projectileClashes(sim).length, 1);
  assert.deepEqual(projectileClashes(sim)[0].projectileIds, [a.id, b.id]);
  projectileNear(removed.x, -.6); projectileNear(removed.age, 0);
});

projectileTest('All simultaneous contacts at the exact end of a frame resolve in that frame', () => {
  const sim = projectileFixture();
  for (const z of [0, 2]) {
    const a = projectileShot(sim, { x: -.75, z, vx: 30 });
    const b = projectileShot(sim, { x: .75, z, vx: -30 });
    a.radius = b.radius = .25;
  }
  sim.updateProjectiles(CFG.dt);
  assert.ok(sim.projectiles.every(p => p.dead));
  assert.equal(projectileClashes(sim).length, 2);
  for (const p of sim.projectiles) projectileNear(p.age, CFG.dt);
});

projectileTest('The full 60-shot pool resolves thirty independent crossings', () => {
  const sim = projectileFixture();
  for (let lane = 0; lane < CFG.proj.maxProj / 2; lane++) {
    projectileShot(sim, { z: lane });
    projectileShot(sim, { x: 1, z: lane, vx: -240 });
  }
  assert.equal(sim.projectiles.length, CFG.proj.maxProj);
  sim.updateProjectiles(CFG.dt);
  assert.ok(sim.projectiles.every(p => p.dead && Number.isFinite(p.x) && Number.isFinite(p.z)));
  assert.equal(projectileClashes(sim).length, CFG.proj.maxProj / 2);
});

let projectileFailures = 0;
for (const { name, fn } of projectileCases) {
  try { fn(); console.log('PASS ' + name); }
  catch (error) { projectileFailures++; console.error('FAIL ' + name + '\n' + error.stack); }
}
console.log('\nProjectiles: ' + (projectileCases.length - projectileFailures) + '/' + projectileCases.length + ' passed');
if (projectileFailures) process.exitCode = 1;
