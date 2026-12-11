import { FIXED_DT, ORB, PLAYER, ROOM_TRANSITION, WAVE_PAUSE } from '../config/balance';
import { ROOM_COUNT } from '../levels/rooms';
import { updateEnemies } from './ai';
import { explode } from './combat';
import { hypot, moveCircle, norm } from './math';
import { resolveProjectiles } from './projectiles';
import { releaseSlot } from './portals';
import type { InputFrame, SimEvent, WorldState } from './types';
import { idleInput } from './types';
import { actorBlocked, loadRoom, spawnProjectile, spawnWave } from './world';

export function stepWorld(world: WorldState, input: InputFrame = idleInput(), dt = FIXED_DT): SimEvent[] {
  if (world.mode === 'victory' || world.mode === 'defeat') return [];
  if (world.mode === 'transition') {
    const events: SimEvent[] = [];
    stepTransition(world, dt, events);
    return events;
  }

  const events: SimEvent[] = [];
  world.time += dt;
  remember(world);
  updatePlayers(world, input, dt, events);
  updateEnemies(world, dt, events);
  updateEmitter(world, dt);
  resolveProjectiles(world, dt, events);
  cleanup(world, dt, events);
  return events;
}

function stepTransition(world: WorldState, dt: number, events: SimEvent[]): void {
  world.time += dt;
  world.transition -= dt;
  if (world.transition > 0) return;
  const hp = world.core.hp;
  loadRoom(world, world.roomIndex + 1, hp);
  events.push({ type: 'room-start', roomIndex: world.roomIndex });
}

function remember(world: WorldState): void {
  for (const player of world.players) {
    player.prevX = player.x;
    player.prevZ = player.z;
  }
  for (const enemy of world.enemies) {
    enemy.prevX = enemy.x;
    enemy.prevZ = enemy.z;
  }
  for (const projectile of world.projectiles) {
    projectile.prevX = projectile.x;
    projectile.prevZ = projectile.z;
  }
}

function updatePlayers(world: WorldState, input: InputFrame, dt: number, events: SimEvent[]): void {
  for (const player of world.players) {
    const command = input.players[player.id];
    player.stun = Math.max(0, player.stun - dt);
    player.stunImmune = Math.max(0, player.stunImmune - dt);
    player.chargeCd = Math.max(0, player.chargeCd - dt);
    if (!command.catch) player.holdCaught.length = 0;
    player.catchHeld = command.catch && player.stun <= 0;

    if (player.stun <= 0) {
      if (command.aimActive) {
        const aim = norm(command.aimX, command.aimZ);
        if (aim) {
          player.facingX = aim.x;
          player.facingZ = aim.z;
        }
      } else if (!command.catch) {
        const facing = norm(command.moveX, command.moveZ);
        if (facing) {
          player.facingX = facing.x;
          player.facingZ = facing.z;
        }
      }
    }

    let dx = 0;
    let dz = 0;
    if (player.stun > 0) {
      dx = player.knockX * dt;
      dz = player.knockZ * dt;
      const keep = Math.max(0, 1 - 8 * dt);
      player.knockX *= keep;
      player.knockZ *= keep;
    } else {
      player.knockX = 0;
      player.knockZ = 0;
      let mx = command.moveX;
      let mz = command.moveZ;
      const magnitude = hypot(mx, mz);
      if (magnitude > 1) {
        mx /= magnitude;
        mz /= magnitude;
      }
      const speed = player.catchHeld ? PLAYER.speed * PLAYER.catchSpeedMul : PLAYER.speed;
      dx = mx * speed * dt;
      dz = mz * speed * dt;
    }

    const next = moveCircle(player.x, player.z, dx, dz, player.radius, (x, z) =>
      actorBlocked(world, x, z, player.radius, player.id),
    );
    player.x = next.x;
    player.z = next.z;

    if (player.slot) {
      player.slot.timer -= dt;
      if (player.slot.timer <= 0) releaseSlot(world, player, events);
    }
  }
}

function updateEmitter(world: WorldState, dt: number): void {
  if (!world.emitter.enabled || world.mode !== 'playing') return;
  const waiting = world.projectiles.filter(
    (projectile) => projectile.alive && projectile.origin === 'emitter' && projectile.faction === 'neutral',
  ).length;
  // A full rack pauses the clock instead of dropping a shot that can never appear.
  if (waiting >= world.emitter.maxOrbs) return;
  world.emitter.timer -= dt;
  if (world.emitter.timer > 0) return;
  world.emitter.timer = world.emitter.interval;
  const dir = norm(world.emitter.dirX, world.emitter.dirZ) ?? { x: 1, z: 0 };
  spawnProjectile(world, {
    kind: 'orb',
    faction: 'neutral',
    origin: 'emitter',
    x: world.emitter.x + dir.x * 0.85,
    z: world.emitter.z + dir.z * 0.85,
    vx: dir.x * ORB.emitterSpeed,
    vz: dir.z * ORB.emitterSpeed,
    radius: ORB.radius,
    enemyDamage: ORB.emitterEnemyDamage,
    coreDamage: ORB.emitterCoreDamage,
    lifetime: ORB.emitterLifetime,
    bounces: true,
  });
}

function cleanup(world: WorldState, dt: number, events: SimEvent[]): void {
  for (let i = world.enemies.length - 1; i >= 0; i--) {
    const enemy = world.enemies[i];
    if (enemy.dying <= 0) continue;
    enemy.dying -= dt;
    if (enemy.dying <= 0) world.enemies.splice(i, 1);
  }

  for (let i = world.projectiles.length - 1; i >= 0; i--) {
    const projectile = world.projectiles[i];
    if (!projectile.alive) {
      world.projectiles.splice(i, 1);
      continue;
    }
    projectile.age += dt;
    if (projectile.age < projectile.lifetime) continue;
    if (projectile.kind === 'bomb' && projectile.faction !== 'neutral') {
      const friendly = projectile.faction === 'friendly';
      const damage = friendly ? projectile.enemyDamage * projectile.multiplier : projectile.coreDamage;
      explode(world, projectile.x, projectile.z, friendly, damage, events);
    }
    world.projectiles.splice(i, 1);
  }

  if (world.mode !== 'playing' || !world.campaign) return;
  if (world.enemies.some((enemy) => enemy.hp > 0)) return;

  if (world.waveTimer > 0) {
    world.waveTimer -= dt;
    if (world.waveTimer <= 0) {
      world.waveTimer = 0;
      world.waveIndex += 1;
      spawnWave(world, world.waveIndex);
    }
    return;
  }

  if (world.waveIndex < world.waves.length - 1) {
    world.waveTimer = WAVE_PAUSE;
    return;
  }

  events.push({ type: 'room-clear', roomIndex: world.roomIndex });
  if (world.roomIndex >= ROOM_COUNT - 1) {
    world.mode = 'victory';
    events.push({ type: 'victory' });
    return;
  }
  world.mode = 'transition';
  world.transition = ROOM_TRANSITION;
}
