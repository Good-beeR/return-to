import { BARREL, BOMB, CATCH, ORB, PLAYER } from '../config/balance';
import { explode } from './combat';
import { hypot, norm } from './math';
import type { FailReason, Player, Projectile, ProjectileKind, SimEvent, WorldState } from './types';
import { destroyObstacle, firstShotBlock, spawnProjectile } from './world';

export interface PortalVolume {
  ox: number;
  oz: number;
  fx: number;
  fz: number;
  range: number;
  half: number;
}

export function portalVolume(player: Player, projectileRadius: number): PortalVolume {
  return {
    ox: player.x + player.facingX * PLAYER.deviceOffset,
    oz: player.z + player.facingZ * PLAYER.deviceOffset,
    fx: player.facingX,
    fz: player.facingZ,
    range: PLAYER.catchRange + projectileRadius,
    half: PLAYER.catchHalfAngle + Math.atan2(projectileRadius, PLAYER.catchRange),
  };
}

export function evaluateCatch(
  world: WorldState,
  player: Player,
  projectile: Projectile,
): { ok: true } | { ok: false; reason: FailReason | 'travel' | 'direction' | 'speed' | 'inactive' } {
  if (!player.catchHeld) return { ok: false, reason: 'inactive' };
  if (player.chargeCd > 0) return { ok: false, reason: 'charge' };
  const partner = world.players[1 - player.id];
  if (partner.slot) return { ok: false, reason: 'slot' };
  if (player.holdCaught.includes(projectile.id)) return { ok: false, reason: 'repeat' };
  if (projectile.travel < projectile.armDistance) return { ok: false, reason: 'travel' };
  const speed = hypot(projectile.vx, projectile.vz);
  if (speed < CATCH.minSpeed) return { ok: false, reason: 'speed' };
  const facingDot = (projectile.vx / speed) * player.facingX + (projectile.vz / speed) * player.facingZ;
  // Entering the mouth means moving against the facing, not riding out with it.
  if (facingDot > CATCH.entryDot) return { ok: false, reason: 'direction' };
  return { ok: true };
}

export function applyCatch(world: WorldState, catcher: Player, projectile: Projectile, events: SimEvent[]): void {
  const partner = world.players[1 - catcher.id];
  let multiplier = 1;
  let combo = 1;
  if (projectile.faction === 'friendly') {
    multiplier = Math.min(CATCH.maxMultiplier, projectile.multiplier * CATCH.amp);
    combo = projectile.combo + 1;
  }
  partner.slot = {
    projectileId: projectile.id,
    kind: projectile.kind,
    origin: projectile.origin,
    enemyDamage: projectile.enemyDamage,
    multiplier,
    combo,
    timer: PLAYER.releaseDelay,
    pierce: projectile.kind === 'barrel' ? BARREL.pierce : 0,
  };
  catcher.chargeCd = PLAYER.chargeCooldown;
  catcher.holdCaught.push(projectile.id);
  if (world.tutorial === 0) world.tutorial = 1;
  events.push({ type: 'catch', playerId: catcher.id, kind: projectile.kind, combo });
  projectile.alive = false;
  // Removal is done by the resolver so a mid-loop splice stays predictable.
}

export function releaseSlot(world: WorldState, player: Player, events: SimEvent[]): void {
  const slot = player.slot;
  if (!slot) return;
  player.slot = null;
  const radius = radiusOf(slot.kind);
  const speed = speedOf(slot.kind);
  const spawnDist = player.radius + radius + 0.08;
  const dx = player.facingX * spawnDist;
  const dz = player.facingZ * spawnDist;
  const blocked = firstShotBlock(world, player.x, player.z, dx, dz, radius);
  const x = player.x + dx * (blocked ? blocked.t : 1);
  const z = player.z + dz * (blocked ? blocked.t : 1);
  events.push({ type: 'release', playerId: player.id, kind: slot.kind, combo: slot.combo, x, z });

  if (blocked && blocked.t < 0.995) {
    if (slot.kind === 'bomb') {
      explode(world, x, z, true, slot.enemyDamage * slot.multiplier, events);
      return;
    }
    if (slot.kind === 'barrel' && blocked.obstacle.destructible) {
      destroyObstacle(world, blocked.obstacle.id, events);
      events.push({ type: 'impact', x, z, kind: 'barrel', blocked: false });
      return;
    }
    events.push({ type: 'fizzle', x, z });
    return;
  }

  const facing = norm(player.facingX, player.facingZ) ?? { x: 0, z: 1 };
  spawnProjectile(
    world,
    {
      kind: slot.kind,
      faction: 'friendly',
      origin: slot.origin,
      x: player.x + facing.x * spawnDist,
      z: player.z + facing.z * spawnDist,
      vx: facing.x * speed,
      vz: facing.z * speed,
      radius,
      enemyDamage: slot.enemyDamage,
      coreDamage: 0,
      multiplier: slot.multiplier,
      combo: slot.combo,
      armDistance: CATCH.armDistance,
      ignorePlayerId: player.id,
      lifetime: lifetimeOf(slot.kind),
      pierce: slot.pierce,
      bounces: false,
    },
    slot.projectileId,
  );
}

function radiusOf(kind: ProjectileKind): number {
  if (kind === 'bomb') return BOMB.radius;
  if (kind === 'barrel') return BARREL.radius;
  return ORB.radius;
}

function speedOf(kind: ProjectileKind): number {
  if (kind === 'bomb') return BOMB.speed;
  if (kind === 'barrel') return BARREL.launchSpeed;
  return ORB.speed;
}

function lifetimeOf(kind: ProjectileKind): number {
  if (kind === 'bomb') return BOMB.lifetime;
  if (kind === 'barrel') return 8;
  return ORB.lifetime;
}
