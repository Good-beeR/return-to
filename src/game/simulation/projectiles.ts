import { BARREL, PLAYER } from '../config/balance';
import { damageCore, explode, hurtEnemy, shieldBlocks, stunPlayer } from './combat';
import { earliestPieHit, hitBefore, hypot, norm, sweepCircleAabb, sweepCircleCircle } from './math';
import { applyCatch, evaluateCatch, portalVolume } from './portals';
import type { Projectile, SimEvent, WorldState } from './types';
import { destroyObstacle, removeProjectile } from './world';

interface Stop {
  t: number;
  priority: number;
  id: number;
  kind: 'catch' | 'enemy' | 'core' | 'wall' | 'bounce';
  playerId?: 0 | 1;
  enemyId?: number;
  obstacleId?: number;
  nx?: number;
  nz?: number;
}

/**
 * Projectiles move on swept paths. Competing catches are ordered by time,
 * then by player id, so two portals cannot duplicate or delete the same object.
 */
export function resolveProjectiles(world: WorldState, dt: number, events: SimEvent[]): void {
  const pending = new Set(world.projectiles.filter((projectile) => projectile.alive).map((projectile) => projectile.id));
  let guard = 0;
  while (pending.size > 0 && guard++ < 48) {
    if (world.mode === 'defeat') break;
    let best: { projectile: Projectile; stop: Stop } | null = null;
    const clear: number[] = [];
    for (const id of pending) {
      const projectile = world.projectiles.find((item) => item.id === id && item.alive);
      if (!projectile) {
        clear.push(id);
        continue;
      }
      const stop = earliestStop(world, projectile, dt, events);
      if (!stop) clear.push(id);
      else if (!best || hitBefore(stop, best.stop) < 0) best = { projectile, stop };
    }
    for (const id of clear) {
      pending.delete(id);
      const projectile = world.projectiles.find((item) => item.id === id && item.alive);
      if (projectile) advance(projectile, dt, 1);
    }
    if (!best) break;
    pending.delete(best.projectile.id);
    softenHeroes(world, best.projectile, best.stop.t, dt, events);
    applyStop(world, best.projectile, best.stop, dt, events);
  }
}

function earliestStop(world: WorldState, projectile: Projectile, dt: number, events: SimEvent[]): Stop | null {
  const dx = projectile.vx * dt;
  const dz = projectile.vz * dt;
  const geos: Stop[] = [];

  for (const player of world.players) {
    if (!player.catchHeld) continue;
    const volume = portalVolume(player, projectile.radius);
    const t = earliestPieHit(
      projectile.x,
      projectile.z,
      projectile.x + dx,
      projectile.z + dz,
      volume.ox,
      volume.oz,
      volume.fx,
      volume.fz,
      volume.range,
      volume.half,
    );
    if (t === null) continue;
    geos.push({ t, priority: 0, id: player.id, kind: 'catch', playerId: player.id });
  }

  if (projectile.faction === 'friendly') {
    for (const enemy of world.enemies) {
      if (enemy.hp <= 0 || projectile.ignored.includes(enemy.id)) continue;
      const t = sweepCircleCircle(
        projectile.x,
        projectile.z,
        dx,
        dz,
        enemy.x,
        enemy.z,
        projectile.radius + enemy.radius,
      );
      if (t === null) continue;
      geos.push({ t, priority: 1, id: enemy.id, kind: 'enemy', enemyId: enemy.id });
    }
  }

  if (projectile.faction === 'hostile' && projectile.coreDamage > 0) {
    const t = sweepCircleCircle(
      projectile.x,
      projectile.z,
      dx,
      dz,
      world.core.x,
      world.core.z,
      projectile.radius + world.core.radius,
    );
    if (t !== null) geos.push({ t, priority: 1, id: 0, kind: 'core' });
  } else if (projectile.faction === 'neutral' && projectile.bounces) {
    const t = sweepCircleCircle(
      projectile.x,
      projectile.z,
      dx,
      dz,
      world.core.x,
      world.core.z,
      projectile.radius + world.core.radius,
    );
    if (t !== null) {
      const px = projectile.x + dx * t;
      const pz = projectile.z + dz * t;
      const normal = norm(px - world.core.x, pz - world.core.z) ?? { x: 0, z: 1 };
      geos.push({ t, priority: 2, id: 0, kind: 'bounce', nx: normal.x, nz: normal.z });
    }
  }

  for (const obstacle of world.obstacles) {
    if (!obstacle.blocksShots) continue;
    const hit = sweepCircleAabb(projectile.x, projectile.z, dx, dz, obstacle, projectile.radius);
    if (!hit) continue;
    const kind = projectile.faction === 'neutral' && projectile.bounces ? 'bounce' : 'wall';
    geos.push({
      t: hit.t,
      priority: 2,
      id: obstacle.id,
      kind,
      obstacleId: obstacle.id,
      nx: hit.nx,
      nz: hit.nz,
    });
  }

  geos.sort(hitBefore);
  for (const geo of geos) {
    if (geo.kind !== 'catch' || geo.playerId === undefined) return geo;
    const player = world.players[geo.playerId];
    const verdict = evaluateCatch(world, player, projectile);
    if (verdict.ok) return geo;
    if (
      (verdict.reason === 'charge' || verdict.reason === 'slot' || verdict.reason === 'repeat') &&
      !projectile.warned[player.id]
    ) {
      projectile.warned[player.id] = true;
      events.push({ type: 'catch-failed', playerId: player.id, reason: verdict.reason });
    }
  }
  return null;
}

function applyStop(world: WorldState, projectile: Projectile, stop: Stop, dt: number, events: SimEvent[]): void {
  const dx = projectile.vx * dt;
  const dz = projectile.vz * dt;
  const x = projectile.x + dx * stop.t;
  const z = projectile.z + dz * stop.t;
  projectile.travel += hypot(dx * stop.t, dz * stop.t);
  projectile.x = x;
  projectile.z = z;

  if (stop.kind === 'catch' && stop.playerId !== undefined) {
    const catcher = world.players[stop.playerId];
    const verdict = evaluateCatch(world, catcher, projectile);
    if (!verdict.ok) {
      advance(projectile, dt, 1 - stop.t);
      return;
    }
    applyCatch(world, catcher, projectile, events);
    removeProjectile(world, projectile.id);
    return;
  }

  if (stop.kind === 'enemy' && stop.enemyId !== undefined) {
    const enemy = world.enemies.find((item) => item.id === stop.enemyId);
    if (!enemy || enemy.hp <= 0) {
      advance(projectile, dt, 1 - stop.t);
      return;
    }
    if (shieldBlocks(enemy, x, z)) {
      events.push({ type: 'impact', x, z, kind: projectile.kind, blocked: true });
      events.push({ type: 'enemy-hit', id: enemy.id, blocked: true });
      removeProjectile(world, projectile.id);
      return;
    }
    if (projectile.kind === 'bomb') {
      explode(world, x, z, true, projectile.enemyDamage * projectile.multiplier, events);
      removeProjectile(world, projectile.id);
      return;
    }
    const damage = projectile.enemyDamage * projectile.multiplier;
    if (projectile.kind === 'barrel' && projectile.pierce > 0) {
      hurtEnemy(world, enemy, damage, events);
      shove(enemy, projectile);
      projectile.pierce -= 1;
      projectile.ignored.push(enemy.id);
      const facing = norm(projectile.vx, projectile.vz) ?? { x: 1, z: 0 };
      projectile.x = enemy.x + facing.x * (enemy.radius + projectile.radius + 0.05);
      projectile.z = enemy.z + facing.z * (enemy.radius + projectile.radius + 0.05);
      events.push({ type: 'impact', x, z, kind: 'barrel', blocked: false });
      return;
    }
    hurtEnemy(world, enemy, damage, events);
    if (projectile.kind === 'barrel') shove(enemy, projectile);
    events.push({ type: 'impact', x, z, kind: projectile.kind, blocked: false });
    removeProjectile(world, projectile.id);
    return;
  }

  if (stop.kind === 'core') {
    if (projectile.kind === 'bomb') explode(world, x, z, false, projectile.coreDamage, events);
    else {
      damageCore(world, projectile.coreDamage, events);
      events.push({ type: 'impact', x, z, kind: projectile.kind, blocked: false });
    }
    removeProjectile(world, projectile.id);
    return;
  }

  if (stop.kind === 'bounce') {
    const nx = stop.nx ?? 0;
    const nz = stop.nz ?? 1;
    projectile.x = x + nx * 0.045;
    projectile.z = z + nz * 0.045;
    const into = projectile.vx * nx + projectile.vz * nz;
    projectile.vx -= 2 * into * nx;
    projectile.vz -= 2 * into * nz;
    return;
  }

  const obstacle = world.obstacles.find((item) => item.id === stop.obstacleId);
  if (projectile.kind === 'bomb') {
    const friendly = projectile.faction === 'friendly';
    const damage = friendly ? projectile.enemyDamage * projectile.multiplier : projectile.coreDamage;
    explode(world, x, z, friendly, damage, events);
    removeProjectile(world, projectile.id);
    return;
  }
  if (projectile.kind === 'barrel' && projectile.faction === 'friendly' && obstacle?.destructible) {
    destroyObstacle(world, obstacle.id, events);
    events.push({ type: 'impact', x, z, kind: 'barrel', blocked: false });
    removeProjectile(world, projectile.id);
    return;
  }
  events.push({ type: 'impact', x, z, kind: projectile.kind, blocked: false });
  removeProjectile(world, projectile.id);
}

/** Hostile orbs pass through heroes: a body is not a shield for the core. */
function softenHeroes(world: WorldState, projectile: Projectile, tStop: number, dt: number, events: SimEvent[]): void {
  if (projectile.faction !== 'hostile' || projectile.kind !== 'orb') return;
  const dx = projectile.vx * dt * tStop;
  const dz = projectile.vz * dt * tStop;
  const facing = norm(projectile.vx, projectile.vz) ?? { x: 0, z: 1 };
  for (const player of world.players) {
    if (player.stunImmune > 0) continue;
    const t = sweepCircleCircle(
      projectile.x,
      projectile.z,
      dx,
      dz,
      player.x,
      player.z,
      projectile.radius + player.radius,
    );
    if (t === null) continue;
    stunPlayer(player, facing.x * PLAYER.knockSpeed, facing.z * PLAYER.knockSpeed, events);
  }
}

function advance(projectile: Projectile, dt: number, span: number): void {
  if (span <= 0) return;
  const dx = projectile.vx * dt * span;
  const dz = projectile.vz * dt * span;
  projectile.x += dx;
  projectile.z += dz;
  projectile.travel += hypot(dx, dz);
}

function shove(enemy: { knockX: number; knockZ: number }, projectile: Projectile): void {
  const facing = norm(projectile.vx, projectile.vz) ?? { x: 1, z: 0 };
  enemy.knockX += facing.x * BARREL.knock;
  enemy.knockZ += facing.z * BARREL.knock;
}
