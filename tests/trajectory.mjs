import assert from 'node:assert/strict';
import { CFG } from '../src/config.js';
import { Simulation } from './support/combat-simulation.mjs';
import { traceProjectileContact } from '../src/projectiles.js';

const trajectoryCases = [];
const trajectoryTest = (name, fn) => trajectoryCases.push({ name, fn });
const trajectoryNear = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, actual + ' != ' + expected);
const trajectoryEvents = (sim, type) => sim.events.filter(event => event.t === type);

function trajectoryFixture(kind = 'orb') {
  const sim = new Simulation(70);
  sim.tutorial = null; sim.walls = []; sim.enemies = []; sim.projectiles = [];
  sim.events = []; sim.barrel = null; sim.spawnQueue = []; sim.emitter = null;
  sim.phase = 'combat'; sim.core.x = 40; sim.core.z = 40;
  const [hero, partner] = sim.heroes;
  Object.assign(hero, { x: 0, z: 0, dx: 1, dz: 0, active: false });
  Object.assign(partner, { x: 6, z: 0, dx: 1, dz: 0, active: false });
  hero.slot = { kind, baseDamage: kind === 'bomb' ? 30 : kind === 'barrel' ? 40 : 25, combo: 0, fuse: 5 };
  return { sim, hero, partner };
}
function trajectoryIncoming(sim, extra = {}) {
  return sim.addProjectile({ kind: 'orb', faction: 'hostile', x: 3, z: 0, vx: -8.2, vz: 0, baseDamage: 25, ...extra });
}
function trajectoryFlight(sim, hero, duration = 1) {
  assert.equal(sim.release(hero), true);
  const launched = sim.projectiles.at(-1);
  for (let frame = 0; frame < Math.ceil(duration / CFG.dt) && !launched.dead; frame++) {
    sim.time += CFG.dt; sim.updateProjectiles(CFG.dt);
  }
  return launched;
}

trajectoryTest('A manually aimed counter-shot ends at the real meeting instead of warning about the ally behind it', () => {
  const { sim, hero } = trajectoryFixture();
  const incoming = trajectoryIncoming(sim);
  const preview = sim.releaseTrace(hero);
  assert.equal(preview.kind, 'clash'); assert.equal(preview.risk, null); assert.equal(preview.assisted, false);
  const outgoing = trajectoryFlight(sim, hero);
  assert.equal(trajectoryEvents(sim, 'projectileClash').length, 1);
  assert.ok(incoming.dead);
  trajectoryNear(preview.x, outgoing.x); trajectoryNear(preview.z, outgoing.z);
  for (const h of sim.heroes) trajectoryNear(h.hp, h.maxHp);
});

trajectoryTest('A manual ray toward an enemy still includes a crossing projectile before that enemy', () => {
  const { sim, hero } = trajectoryFixture();
  const enemy = sim.addEnemy('shooter', 8, 0);
  trajectoryIncoming(sim);
  const preview = sim.releaseTrace(hero);
  assert.equal(preview.kind, 'clash'); assert.equal(preview.risk, null);
  const outgoing = trajectoryFlight(sim, hero);
  trajectoryNear(preview.x, outgoing.x);
  assert.equal(trajectoryEvents(sim, 'projectileClash').length, 1);
  trajectoryNear(enemy.hp, enemy.maxHp);
});

trajectoryTest('Paths crossing at different times do not promise a counter-shot', () => {
  const { sim, hero } = trajectoryFixture();
  trajectoryIncoming(sim, { x: 2, z: -3, vx: 0, vz: 8.2 });
  const preview = sim.releaseTrace(hero);
  assert.equal(preview.kind, 'hero'); assert.equal(preview.risk, 'hero');
  trajectoryFlight(sim, hero);
  assert.equal(trajectoryEvents(sim, 'projectileClash').length, 0);
});

trajectoryTest('An earlier wall on the outgoing path takes priority over a later meeting', () => {
  const { sim, hero } = trajectoryFixture();
  sim.walls = [{ id: 100, x: .6, z: 0, hw: .1, hd: 1, broken: false }];
  trajectoryIncoming(sim);
  const preview = sim.releaseTrace(hero);
  assert.equal(preview.kind, 'wall');
  const outgoing = trajectoryFlight(sim, hero);
  trajectoryNear(preview.x, outgoing.x);
  assert.equal(trajectoryEvents(sim, 'projectileClash').length, 0);
});

trajectoryTest('An incoming shot destroyed at a separating wall cannot become a later counter target', () => {
  const { sim, hero } = trajectoryFixture();
  sim.walls = [{ id: 101, x: 2, z: 0, hw: .1, hd: 1, broken: false }];
  trajectoryIncoming(sim);
  const preview = sim.releaseTrace(hero);
  assert.equal(preview.kind, 'wall');
  const outgoing = trajectoryFlight(sim, hero);
  trajectoryNear(preview.x, outgoing.x);
  assert.equal(trajectoryEvents(sim, 'projectileClash').length, 0);
});

trajectoryTest('An incoming shot hitting a body first cannot falsely clear the outgoing body risk', () => {
  const { sim, hero, partner } = trajectoryFixture();
  partner.x = 2.4;
  trajectoryIncoming(sim);
  const preview = sim.releaseTrace(hero);
  assert.equal(preview.kind, 'hero'); assert.equal(preview.risk, 'hero');
  const outgoing = trajectoryFlight(sim, hero);
  trajectoryNear(preview.x, outgoing.x);
  assert.equal(trajectoryEvents(sim, 'projectileClash').length, 0);
  assert.ok(trajectoryEvents(sim, 'heroStun').length > 0);
});

trajectoryTest('An incoming shot already touching the issuing body cannot be rescued retroactively', () => {
  const { sim, hero } = trajectoryFixture();
  trajectoryIncoming(sim, { x: .4 });
  const preview = sim.releaseTrace(hero);
  assert.equal(preview.kind, 'hero'); assert.equal(preview.risk, 'hero');
  trajectoryFlight(sim, hero);
  assert.equal(trajectoryEvents(sim, 'projectileClash').length, 0);
  assert.ok(sim.stats.heroHits > 0);
});

trajectoryTest('An earlier capture removes a potential meeting from the preview', () => {
  const { sim, hero, partner } = trajectoryFixture();
  Object.assign(partner, { x: 1.8, z: .8, dx: 1, dz: 0, active: true });
  const incoming = trajectoryIncoming(sim);
  const preview = sim.releaseTrace(hero);
  assert.equal(preview.kind, null); assert.equal(preview.risk, null);
  const outgoing = trajectoryFlight(sim, hero, .4);
  assert.ok(incoming.dead && !outgoing.dead);
  assert.equal(sim.stats.catches, 1);
  assert.equal(trajectoryEvents(sim, 'projectileClash').length, 0);
});

trajectoryTest('Incoming fuse expiry before a meeting cannot erase a genuine outgoing risk', () => {
  const { sim, hero } = trajectoryFixture();
  trajectoryIncoming(sim, { kind: 'bomb', vx: -3.7, fuse: .05 });
  const preview = sim.releaseTrace(hero);
  assert.equal(preview.kind, 'hero'); assert.equal(preview.risk, 'hero');
  trajectoryFlight(sim, hero);
  assert.equal(trajectoryEvents(sim, 'explosion').length, 1);
  assert.equal(trajectoryEvents(sim, 'projectileClash').length, 0);
});

trajectoryTest('Neutral lifetime expiry before a meeting is also respected', () => {
  const { sim, hero } = trajectoryFixture();
  const incoming = trajectoryIncoming(sim, { faction: 'neutral', life: .05 });
  incoming.age = .01;
  const preview = sim.releaseTrace(hero);
  assert.equal(preview.kind, 'hero'); assert.equal(preview.risk, 'hero');
  trajectoryFlight(sim, hero);
  assert.equal(trajectoryEvents(sim, 'projectileClash').length, 0);
});

trajectoryTest('A returned bomb meeting another shot has no predicted blast and no real explosion', () => {
  const { sim, hero } = trajectoryFixture('bomb');
  trajectoryIncoming(sim);
  const preview = sim.releaseTrace(hero);
  assert.equal(preview.kind, 'clash'); assert.equal(preview.risk, null);
  const outgoing = trajectoryFlight(sim, hero);
  trajectoryNear(preview.x, outgoing.x);
  assert.equal(trajectoryEvents(sim, 'projectileClash').length, 1);
  assert.equal(trajectoryEvents(sim, 'explosion').length, 0);
  for (const h of sim.heroes) trajectoryNear(h.hp, h.maxHp);
});

trajectoryTest('A clash tied exactly with an incoming fuse wins consistently with real collision rules', () => {
  const { sim, hero } = trajectoryFixture();
  const meeting = (3 - CFG.proj.orbR - CFG.proj.bombR) / (CFG.proj.returnSpeed + CFG.proj.bombSpeed);
  trajectoryIncoming(sim, { kind: 'bomb', vx: -CFG.proj.bombSpeed, fuse: meeting });
  const preview = sim.releaseTrace(hero);
  assert.equal(preview.kind, 'clash'); assert.equal(preview.risk, null);
  const outgoing = trajectoryFlight(sim, hero);
  trajectoryNear(preview.x, outgoing.x);
  assert.equal(trajectoryEvents(sim, 'projectileClash').length, 1);
  assert.equal(trajectoryEvents(sim, 'explosion').length, 0);
});

trajectoryTest('Dead projectiles waiting for cleanup are not offered as protective collisions', () => {
  const { sim, hero } = trajectoryFixture();
  trajectoryIncoming(sim).dead = true;
  const preview = sim.releaseTrace(hero);
  assert.equal(preview.kind, 'hero'); assert.equal(preview.risk, 'hero');
});

trajectoryTest('Two existing shots that cancel each other earlier cannot promise a safe return', () => {
  const { sim, hero } = trajectoryFixture();
  trajectoryIncoming(sim);
  trajectoryIncoming(sim, { x: 4, vx: -20 });
  const preview = sim.releaseTrace(hero);
  assert.equal(preview.kind, 'hero'); assert.equal(preview.risk, 'hero');
  const outgoing = trajectoryFlight(sim, hero);
  trajectoryNear(preview.x, outgoing.x);
  const clashes = trajectoryEvents(sim, 'projectileClash');
  assert.equal(clashes.length, 1);
  assert.ok(!clashes[0].projectileIds.includes(outgoing.id));
});

trajectoryTest('Repeated previews do not mutate owner clearance, timers, aim, slots, geometry or event queues', () => {
  const { sim, hero, partner } = trajectoryFixture();
  Object.assign(partner, { x: 1.8, z: .8, dx: 1, dz: 0, active: true, charge: 0 });
  const incoming = trajectoryIncoming(sim, { lastOwner: hero.id, ownerCleared: false, lockUntil: 5 });
  sim.walls.push({ id: 901, x: -2, z: 0, hw: .1, hd: 1, broken: false });
  const snapshot = () => JSON.stringify(sim, (key, value) =>
    value instanceof Set ? [...value] : value instanceof Map ? [...value] : value);
  const before = snapshot(), expected = sim.releaseTrace(hero);
  assert.equal(incoming.ownerCleared, false);
  for (let query = 0; query < 12; query++) assert.deepEqual(sim.releaseTrace(hero), expected);
  assert.equal(snapshot(), before);
  assert.equal(incoming.ownerCleared, false);
  // The lower-level query must also return an independent projectile record.
  const contact = traceProjectileContact(sim, incoming, 1);
  assert.ok(contact && contact.p !== incoming);
  assert.equal(contact.p.ownerCleared, true);
  assert.equal(snapshot(), before);
});

let trajectoryFailures = 0;
for (const { name, fn } of trajectoryCases) {
  try { fn(); console.log('PASS ' + name); }
  catch (error) { trajectoryFailures++; console.error('FAIL ' + name + '\n' + error.stack); }
}
console.log('\nTrajectory: ' + (trajectoryCases.length - trajectoryFailures) + '/' + trajectoryCases.length + ' passed');
if (trajectoryFailures) process.exitCode = 1;
