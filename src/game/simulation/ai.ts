import { BOMB, BOMBER, ORB, RAMMER, SHIELD, SHOOTER } from '../config/balance';
import { damageCore, stunPlayer } from './combat';
import { circleHitsCircle, hypot, moveCircle, norm, rotateToward } from './math';
import type { Enemy, Player, SimEvent, WorldState } from './types';
import { enemyBlocked, spawnProjectile, staticBlocked } from './world';

export function updateEnemies(world: WorldState, dt: number, events: SimEvent[]): void {
  for (const enemy of world.enemies) {
    if (enemy.hp <= 0) continue;
    applyKnock(world, enemy, dt);
    switch (enemy.archetype) {
      case 'shooter':
        tickShooter(world, enemy, dt);
        break;
      case 'shield':
        tickShield(world, enemy, dt);
        break;
      case 'bomber':
        tickBomber(world, enemy, dt);
        break;
      case 'rammer':
        tickRammer(world, enemy, dt, events);
        break;
    }
  }
  separateEnemies(world);
}

function tickShooter(world: WorldState, enemy: Enemy, dt: number): void {
  look(enemy, world.core.x, world.core.z, SHOOTER.turnRate, dt);
  enemy.timer -= dt;
  if (enemy.timer > 0) return;
  if (enemy.state === 'telegraph') {
    fireOrb(world, enemy, ORB.speed, ORB.enemyDamage, ORB.coreDamage);
    setState(enemy, 'recover', SHOOTER.recover);
  } else {
    setState(enemy, 'telegraph', SHOOTER.telegraph);
  }
}

function tickBomber(world: WorldState, enemy: Enemy, dt: number): void {
  look(enemy, world.core.x, world.core.z, BOMBER.turnRate, dt);
  enemy.timer -= dt;
  if (enemy.timer > 0) return;
  if (enemy.state === 'telegraph') {
    fireBomb(world, enemy);
    setState(enemy, 'recover', BOMBER.recover);
  } else {
    setState(enemy, 'telegraph', BOMBER.telegraph);
  }
}

function tickShield(world: WorldState, enemy: Enemy, dt: number): void {
  if (enemy.state === 'idle') {
    advanceGuard(enemy, dt);
    enemy.attackCd = Math.max(0, enemy.attackCd - dt);
    const quarry = nearestPlayer(world, enemy);
    const rate = enemy.guard === 'open' ? SHIELD.openTurnRate : SHIELD.turnRate;
    look(enemy, quarry.x, quarry.z, rate, dt);
    driftTowardCore(world, enemy, dt);
    if (enemy.attackCd <= 0 && enemy.guard === 'closed') setState(enemy, 'telegraph', SHIELD.telegraph);
    return;
  }

  enemy.guard = 'closed';
  if (enemy.state === 'telegraph') {
    look(enemy, world.core.x, world.core.z, SHIELD.aimRate, dt);
    enemy.timer -= dt;
    if (enemy.timer <= 0) {
      fireOrb(world, enemy, SHIELD.boltSpeed, SHIELD.boltEnemyDamage, SHIELD.boltCoreDamage);
      setState(enemy, 'recover', SHIELD.recover);
    }
    return;
  }

  enemy.timer -= dt;
  const quarry = nearestPlayer(world, enemy);
  look(enemy, quarry.x, quarry.z, SHIELD.turnRate, dt);
  if (enemy.timer <= 0) {
    enemy.attackCd = SHIELD.attackGap;
    setState(enemy, 'idle', 0);
  }
}

function tickRammer(world: WorldState, enemy: Enemy, dt: number, events: SimEvent[]): void {
  if (enemy.state === 'seek') {
    enemy.attackCd = Math.max(0, enemy.attackCd - dt);
    const target = world.players[enemy.focus] ?? world.players[0];
    look(enemy, target.x, target.z, RAMMER.turnRate, dt);
    const dx = target.x - enemy.x;
    const dz = target.z - enemy.z;
    const distance = hypot(dx, dz);
    if (distance > 1.15) {
      const step = norm(dx, dz);
      if (step) {
        const next = moveCircle(
          enemy.x,
          enemy.z,
          step.x * RAMMER.seekSpeed * dt,
          step.z * RAMMER.seekSpeed * dt,
          enemy.radius,
          (x, z) => enemyBlocked(world, enemy, x, z),
        );
        enemy.x = next.x;
        enemy.z = next.z;
      }
    }
    if (enemy.attackCd <= 0 && distance < RAMMER.triggerRange && distance > 0.85) {
      setState(enemy, 'telegraph', RAMMER.telegraph);
    }
    return;
  }

  if (enemy.state === 'telegraph') {
    const target = world.players[enemy.focus] ?? world.players[0];
    const tracking = enemy.timer > RAMMER.telegraph - RAMMER.trackTime;
    if (tracking) look(enemy, target.x, target.z, 8, dt);
    enemy.timer -= dt;
    if (enemy.timer <= 0) {
      const facing = norm(enemy.facingX, enemy.facingZ) ?? { x: 0, z: 1 };
      enemy.dashX = facing.x;
      enemy.dashZ = facing.z;
      enemy.dashLeft = RAMMER.dashDistance;
      enemy.dashHitCore = false;
      enemy.state = 'dash';
      enemy.stateDuration = 0.45;
      enemy.timer = 0.45;
    }
    return;
  }

  if (enemy.state === 'dash') {
    const distance = Math.min(RAMMER.dashSpeed * dt, Math.max(0, enemy.dashLeft));
    const beforeX = enemy.x;
    const beforeZ = enemy.z;
    const next = moveCircle(
      enemy.x,
      enemy.z,
      enemy.dashX * distance,
      enemy.dashZ * distance,
      enemy.radius,
      (x, z) => staticBlocked(world, x, z, enemy.radius),
    );
    enemy.x = next.x;
    enemy.z = next.z;
    const moved = hypot(enemy.x - beforeX, enemy.z - beforeZ);
    enemy.dashLeft -= moved;
    if (moved < distance * 0.45) {
      beginRecover(enemy);
      return;
    }
    for (const player of world.players) {
      if (!circleHitsCircle(enemy.x, enemy.z, enemy.radius, player.x, player.z, player.radius)) continue;
      const push = norm(enemy.dashX, enemy.dashZ) ?? { x: 1, z: 0 };
      stunPlayer(player, push.x * RAMMER.knockSpeed, push.z * RAMMER.knockSpeed, events);
      enemy.x = player.x - push.x * (enemy.radius + player.radius + 0.04);
      enemy.z = player.z - push.z * (enemy.radius + player.radius + 0.04);
      beginRecover(enemy);
      return;
    }
    if (
      circleHitsCircle(enemy.x, enemy.z, enemy.radius, world.core.x, world.core.z, world.core.radius) &&
      !enemy.dashHitCore
    ) {
      enemy.dashHitCore = true;
      damageCore(world, RAMMER.coreDamage, events);
      beginRecover(enemy);
      return;
    }
    if (enemy.dashLeft <= 0) beginRecover(enemy);
    return;
  }

  enemy.timer -= dt;
  if (enemy.timer <= 0) {
    enemy.attackCd = 0.4;
    setState(enemy, 'seek', 0);
  }
}

function beginRecover(enemy: Enemy): void {
  enemy.focus = enemy.focus === 0 ? 1 : 0;
  setState(enemy, 'recover', RAMMER.recover);
}

function advanceGuard(enemy: Enemy, dt: number): void {
  enemy.guardPhase += dt;
  if (enemy.guardPhase >= SHIELD.guardCycle) enemy.guardPhase -= SHIELD.guardCycle;
  if (enemy.guardPhase >= SHIELD.guardOpenAt) enemy.guard = 'open';
  else if (enemy.guardPhase >= SHIELD.guardTelegraphAt) enemy.guard = 'telegraph';
  else enemy.guard = 'closed';
}

function driftTowardCore(world: WorldState, enemy: Enemy, dt: number): void {
  const dx = world.core.x - enemy.x;
  const dz = world.core.z - enemy.z;
  if (hypot(dx, dz) <= SHIELD.holdCoreDistance) return;
  const step = norm(dx, dz);
  if (!step) return;
  const next = moveCircle(
    enemy.x,
    enemy.z,
    step.x * SHIELD.drift * dt,
    step.z * SHIELD.drift * dt,
    enemy.radius,
    (x, z) => enemyBlocked(world, enemy, x, z),
  );
  enemy.x = next.x;
  enemy.z = next.z;
}

function fireOrb(world: WorldState, enemy: Enemy, speed: number, enemyDamage: number, coreDamage: number): void {
  const facing = norm(enemy.facingX, enemy.facingZ) ?? { x: 0, z: 1 };
  const distance = enemy.radius + ORB.radius + 0.06;
  spawnProjectile(world, {
    kind: 'orb',
    faction: 'hostile',
    origin: 'enemy',
    x: enemy.x + facing.x * distance,
    z: enemy.z + facing.z * distance,
    vx: facing.x * speed,
    vz: facing.z * speed,
    radius: ORB.radius,
    enemyDamage,
    coreDamage,
    lifetime: ORB.lifetime,
  });
}

function fireBomb(world: WorldState, enemy: Enemy): void {
  const facing = norm(enemy.facingX, enemy.facingZ) ?? { x: 0, z: 1 };
  const distance = enemy.radius + BOMB.radius + 0.06;
  spawnProjectile(world, {
    kind: 'bomb',
    faction: 'hostile',
    origin: 'enemy',
    x: enemy.x + facing.x * distance,
    z: enemy.z + facing.z * distance,
    vx: facing.x * BOMB.speed,
    vz: facing.z * BOMB.speed,
    radius: BOMB.radius,
    enemyDamage: BOMB.enemyDamage,
    coreDamage: BOMB.coreDamage,
    lifetime: BOMB.lifetime,
  });
}

function look(enemy: Enemy, x: number, z: number, rate: number, dt: number): void {
  const next = rotateToward(enemy.facingX, enemy.facingZ, x - enemy.x, z - enemy.z, rate * dt);
  enemy.facingX = next.x;
  enemy.facingZ = next.z;
}

function nearestPlayer(world: WorldState, enemy: Enemy): Player {
  let best = world.players[0];
  let bestDistance = Infinity;
  for (const player of world.players) {
    const distance = hypot(player.x - enemy.x, player.z - enemy.z);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = player;
    }
  }
  return best;
}

function applyKnock(world: WorldState, enemy: Enemy, dt: number): void {
  if (Math.abs(enemy.knockX) < 0.01 && Math.abs(enemy.knockZ) < 0.01) return;
  const next = moveCircle(
    enemy.x,
    enemy.z,
    enemy.knockX * dt,
    enemy.knockZ * dt,
    enemy.radius,
    (x, z) => staticBlocked(world, x, z, enemy.radius),
  );
  enemy.x = next.x;
  enemy.z = next.z;
  const keep = Math.max(0, 1 - 7 * dt);
  enemy.knockX *= keep;
  enemy.knockZ *= keep;
}

function separateEnemies(world: WorldState): void {
  const enemies = world.enemies;
  for (let i = 0; i < enemies.length; i++) {
    for (let j = i + 1; j < enemies.length; j++) {
      const a = enemies[i];
      const b = enemies[j];
      if (a.hp <= 0 || b.hp <= 0) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const distance = hypot(dx, dz);
      const need = a.radius + b.radius;
      if (distance >= need || distance < 1e-6) continue;
      const push = (need - distance) / 2;
      const nx = dx / distance;
      const nz = dz / distance;
      a.x -= nx * push;
      a.z -= nz * push;
      b.x += nx * push;
      b.z += nz * push;
    }
  }
}

function setState(enemy: Enemy, state: string, duration: number): void {
  enemy.state = state;
  enemy.timer = duration;
  enemy.stateDuration = duration;
}
