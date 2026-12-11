import { BARREL, BOMBER, CORE, ORB, PLAYER, RAMMER, SHIELD, SHOOTER } from '../config/balance';
import { ROOM_COUNT, ROOMS, type RoomDef } from '../levels/rooms';
import { circleHitsAabb, circleHitsCircle, norm, sweepCircleAabb } from './math';
import type {
  Bounds,
  Enemy,
  Obstacle,
  Player,
  Projectile,
  SimEvent,
  WaveSpawn,
  WorldState,
} from './types';

export interface SpawnShot {
  kind: Projectile['kind'];
  faction: Projectile['faction'];
  origin: Projectile['origin'];
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  enemyDamage: number;
  coreDamage: number;
  multiplier?: number;
  combo?: number;
  armDistance?: number;
  ignorePlayerId?: number;
  lifetime: number;
  pierce?: number;
  bounces?: boolean;
}

export function createWorld(seed = 1): WorldState {
  const world = blankWorld(seed, ROOMS[0].bounds);
  world.campaign = true;
  loadRoom(world, 0, CORE.maxHp);
  return world;
}

/** Empty field for rule tests. Clearing it does not win a campaign. */
export function createArena(seed = 1): WorldState {
  const bounds = { minX: -12, maxX: 12, minZ: -12, maxZ: 12 };
  const world = blankWorld(seed, bounds);
  world.campaign = false;
  world.core.x = 0;
  world.core.z = -10;
  world.emitter.enabled = false;
  world.players[0].x = -2;
  world.players[0].z = 0;
  world.players[0].facingX = 0;
  world.players[0].facingZ = 1;
  world.players[1].x = 2;
  world.players[1].z = 0;
  world.players[1].facingX = 0;
  world.players[1].facingZ = 1;
  return world;
}

export function restartSession(previous: WorldState): WorldState {
  return createWorld(previous.seed);
}

export function loadRoom(world: WorldState, index: number, coreHp: number): void {
  const room = ROOMS[index];
  if (!room) return;
  world.roomIndex = index;
  world.mode = 'playing';
  world.transition = 0;
  world.waveIndex = 0;
  world.waveTimer = 0;
  world.bounds = { ...room.bounds };
  world.core.x = room.core.x;
  world.core.z = room.core.z;
  world.core.hp = coreHp;
  world.core.maxHp = CORE.maxHp;
  world.core.radius = CORE.radius;
  world.enemies = [];
  world.projectiles = [];
  world.obstacles = [];
  world.waves = room.waves.map((wave) => wave.map((spawn) => ({ ...spawn })));
  if (index > 0) world.tutorial = 3;

  const dir = norm(room.emitter.dirX, room.emitter.dirZ) ?? { x: 1, z: 0 };
  world.emitter = {
    x: room.emitter.x,
    z: room.emitter.z,
    dirX: dir.x,
    dirZ: dir.z,
    timer: 0.85,
    interval: ORB.emitterInterval,
    maxOrbs: ORB.emitterMax,
    enabled: true,
  };

  placePlayers(world, room);
  addPerimeter(world, room.bounds);
  for (const spec of room.obstacles) addObstacle(world, spec);
  if (room.waves[0]) spawnWave(world, 0);
  if (room.barrel) {
    spawnProjectile(world, {
      kind: 'barrel',
      faction: 'neutral',
      origin: 'barrel',
      x: room.barrel.x,
      z: room.barrel.z,
      vx: room.barrel.vx,
      vz: room.barrel.vz,
      radius: BARREL.radius,
      enemyDamage: BARREL.enemyDamage,
      coreDamage: 0,
      lifetime: 10_000,
      bounces: true,
      pierce: 0,
    });
  }
}

export function spawnWave(world: WorldState, index: number): void {
  const wave = world.waves[index];
  if (!wave) return;
  for (const spawn of wave) spawnEnemy(world, spawn);
}

export function spawnEnemy(world: WorldState, spawn: WaveSpawn): Enemy {
  const stats = enemyStats(spawn.archetype);
  const facing = norm(spawn.facingX, spawn.facingZ) ?? { x: 0, z: -1 };
  const intro = enemyIntro(spawn.archetype);
  const enemy: Enemy = {
    id: world.nextId++,
    archetype: spawn.archetype,
    x: spawn.x,
    z: spawn.z,
    prevX: spawn.x,
    prevZ: spawn.z,
    facingX: facing.x,
    facingZ: facing.z,
    hp: stats.hp,
    maxHp: stats.hp,
    radius: stats.radius,
    state: intro.state,
    timer: intro.timer,
    stateDuration: intro.timer,
    attackCd: intro.attackCd,
    guardPhase: 0.15,
    guard: 'closed',
    dashX: facing.x,
    dashZ: facing.z,
    dashLeft: 0,
    dashHitCore: false,
    knockX: 0,
    knockZ: 0,
    dying: 0,
    focus: 0,
  };
  world.enemies.push(enemy);
  return enemy;
}

export function spawnProjectile(world: WorldState, shot: SpawnShot, id?: number): Projectile {
  const projectile: Projectile = {
    id: id ?? world.nextId++,
    kind: shot.kind,
    faction: shot.faction,
    origin: shot.origin,
    x: shot.x,
    z: shot.z,
    prevX: shot.x,
    prevZ: shot.z,
    vx: shot.vx,
    vz: shot.vz,
    radius: shot.radius,
    enemyDamage: shot.enemyDamage,
    coreDamage: shot.coreDamage,
    multiplier: shot.multiplier ?? 1,
    combo: shot.combo ?? 0,
    armDistance: shot.armDistance ?? 0,
    travel: 0,
    ignorePlayerId: shot.ignorePlayerId ?? -1,
    age: 0,
    lifetime: shot.lifetime,
    pierce: shot.pierce ?? 0,
    ignored: [],
    warned: [false, false],
    bounces: shot.bounces ?? false,
    alive: true,
  };
  world.projectiles.push(projectile);
  return projectile;
}

export function removeProjectile(world: WorldState, id: number): void {
  const index = world.projectiles.findIndex((projectile) => projectile.id === id);
  if (index >= 0) world.projectiles.splice(index, 1);
}

export function staticBlocked(world: WorldState, x: number, z: number, radius: number): boolean {
  const bounds = world.bounds;
  if (
    x < bounds.minX + radius - 1e-4 ||
    x > bounds.maxX - radius + 1e-4 ||
    z < bounds.minZ + radius - 1e-4 ||
    z > bounds.maxZ - radius + 1e-4
  ) {
    return true;
  }
  for (const obstacle of world.obstacles) {
    if (!obstacle.blocksMovement) continue;
    if (circleHitsAabb(x, z, radius, obstacle)) return true;
  }
  if (circleHitsCircle(x, z, radius, world.core.x, world.core.z, world.core.radius * 0.92)) return true;
  if (world.emitter.enabled && circleHitsCircle(x, z, radius, world.emitter.x, world.emitter.z, 0.46)) {
    return true;
  }
  return false;
}

export function actorBlocked(world: WorldState, x: number, z: number, radius: number, selfId: number): boolean {
  if (staticBlocked(world, x, z, radius)) return true;
  for (const enemy of world.enemies) {
    if (enemy.hp <= 0) continue;
    if (circleHitsCircle(x, z, radius, enemy.x, enemy.z, enemy.radius)) return true;
  }
  for (const player of world.players) {
    if (player.id === selfId) continue;
    if (circleHitsCircle(x, z, radius, player.x, player.z, player.radius)) return true;
  }
  return false;
}

export function enemyBlocked(world: WorldState, enemy: Enemy, x: number, z: number): boolean {
  if (staticBlocked(world, x, z, enemy.radius)) return true;
  for (const player of world.players) {
    if (circleHitsCircle(x, z, enemy.radius, player.x, player.z, player.radius)) return true;
  }
  for (const other of world.enemies) {
    if (other.id === enemy.id || other.hp <= 0) continue;
    if (circleHitsCircle(x, z, enemy.radius, other.x, other.z, other.radius)) return true;
  }
  return false;
}

export function firstShotBlock(
  world: WorldState,
  x: number,
  z: number,
  dx: number,
  dz: number,
  radius: number,
): { t: number; obstacle: Obstacle; nx: number; nz: number } | null {
  let best: { t: number; obstacle: Obstacle; nx: number; nz: number } | null = null;
  for (const obstacle of world.obstacles) {
    if (!obstacle.blocksShots) continue;
    const hit = sweepObstacle(x, z, dx, dz, obstacle, radius);
    if (!hit) continue;
    if (!best || hit.t < best.t) best = { t: hit.t, obstacle, nx: hit.nx, nz: hit.nz };
  }
  return best;
}

export function roomDef(index: number): RoomDef {
  return ROOMS[Math.max(0, Math.min(ROOM_COUNT - 1, index))];
}

export function destroyObstacle(world: WorldState, id: number, events: SimEvent[]): void {
  const obstacle = world.obstacles.find((item) => item.id === id);
  if (!obstacle) return;
  world.obstacles = world.obstacles.filter((item) => item.id !== id);
  events.push({ type: 'wall-break', id: obstacle.id });
}

function sweepObstacle(
  x: number,
  z: number,
  dx: number,
  dz: number,
  obstacle: Obstacle,
  radius: number,
): { t: number; nx: number; nz: number } | null {
  return sweepCircleAabb(x, z, dx, dz, obstacle, radius);
}

function blankWorld(seed: number, bounds: Bounds): WorldState {
  const world: WorldState = {
    seed,
    time: 0,
    mode: 'playing',
    campaign: false,
    roomIndex: 0,
    waveIndex: 0,
    waveTimer: 0,
    transition: 0,
    tutorial: 0,
    bounds: { ...bounds },
    core: { x: 0, z: -3, radius: CORE.radius, hp: CORE.maxHp, maxHp: CORE.maxHp },
    emitter: {
      x: 4,
      z: -3,
      dirX: -1,
      dirZ: 0,
      timer: 2,
      interval: ORB.emitterInterval,
      maxOrbs: ORB.emitterMax,
      enabled: false,
    },
    players: [makePlayer(0, -1.5, -1), makePlayer(1, 1.5, -1)],
    enemies: [],
    projectiles: [],
    obstacles: [],
    waves: [],
    nextId: 1,
  };
  addPerimeter(world, bounds);
  return world;
}

function makePlayer(id: 0 | 1, x: number, z: number): Player {
  return {
    id,
    x,
    z,
    prevX: x,
    prevZ: z,
    facingX: 0,
    facingZ: 1,
    radius: PLAYER.radius,
    stun: 0,
    stunImmune: 0,
    chargeCd: 0,
    knockX: 0,
    knockZ: 0,
    slot: null,
    holdCaught: [],
    catchHeld: false,
  };
}

function placePlayers(world: WorldState, room: RoomDef): void {
  for (let i = 0; i < 2; i++) {
    const spawn = room.players[i];
    const player = world.players[i];
    player.x = spawn.x;
    player.z = spawn.z;
    player.prevX = spawn.x;
    player.prevZ = spawn.z;
    player.facingX = 0;
    player.facingZ = 1;
    player.stun = 0;
    player.stunImmune = 0;
    player.chargeCd = 0;
    player.knockX = 0;
    player.knockZ = 0;
    player.slot = null;
    player.holdCaught = [];
    player.catchHeld = false;
  }
}

function addPerimeter(world: WorldState, bounds: Bounds): void {
  const t = 0.8;
  const { minX, maxX, minZ, maxZ } = bounds;
  // The south wall sits between the camera and the core, so it stays low.
  const walls = [
    { minX: minX - t, maxX: minX, minZ: minZ - t, maxZ: maxZ + t, height: 2.15 },
    { minX: maxX, maxX: maxX + t, minZ: minZ - t, maxZ: maxZ + t, height: 2.15 },
    { minX: minX - t, maxX: maxX + t, minZ: minZ - t, maxZ: minZ, height: 0.42 },
    { minX: minX - t, maxX: maxX + t, minZ: maxZ, maxZ: maxZ + t, height: 2.15 },
  ];
  for (const wall of walls) {
    addObstacle(world, { ...wall, style: 'wall' });
  }
}

function addObstacle(
  world: WorldState,
  spec: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    height: number;
    style: Obstacle['style'];
    destructible?: boolean;
  },
): Obstacle {
  const obstacle: Obstacle = {
    id: world.nextId++,
    minX: spec.minX,
    maxX: spec.maxX,
    minZ: spec.minZ,
    maxZ: spec.maxZ,
    height: spec.height,
    blocksMovement: true,
    blocksShots: true,
    destructible: spec.destructible ?? false,
    style: spec.style,
  };
  world.obstacles.push(obstacle);
  return obstacle;
}

function enemyStats(archetype: WaveSpawn['archetype']): { hp: number; radius: number } {
  switch (archetype) {
    case 'shooter':
      return { hp: SHOOTER.hp, radius: SHOOTER.radius };
    case 'shield':
      return { hp: SHIELD.hp, radius: SHIELD.radius };
    case 'bomber':
      return { hp: BOMBER.hp, radius: BOMBER.radius };
    case 'rammer':
      return { hp: RAMMER.hp, radius: RAMMER.radius };
  }
}

function enemyIntro(archetype: WaveSpawn['archetype']): { state: string; timer: number; attackCd: number } {
  switch (archetype) {
    case 'shooter':
      return { state: 'telegraph', timer: SHOOTER.intro, attackCd: 0 };
    case 'shield':
      return { state: 'idle', timer: 0, attackCd: SHIELD.introCd };
    case 'bomber':
      return { state: 'telegraph', timer: BOMBER.intro, attackCd: 0 };
    case 'rammer':
      return { state: 'seek', timer: 0, attackCd: RAMMER.introCd };
  }
}
