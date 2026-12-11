export type Faction = 'hostile' | 'friendly' | 'neutral';
export type ProjectileKind = 'orb' | 'bomb' | 'barrel';
export type Origin = 'enemy' | 'emitter' | 'barrel';
export type Archetype = 'shooter' | 'shield' | 'bomber' | 'rammer';
export type GuardState = 'closed' | 'telegraph' | 'open';
export type Mode = 'playing' | 'transition' | 'victory' | 'defeat';

export interface Obstacle {
  id: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  blocksMovement: boolean;
  blocksShots: boolean;
  destructible: boolean;
  style: 'wall' | 'block' | 'pillar' | 'cracked' | 'cover';
}

export interface Projectile {
  id: number;
  kind: ProjectileKind;
  faction: Faction;
  origin: Origin;
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  vx: number;
  vz: number;
  radius: number;
  /** Damage dealt to enemies after a portal redirect, before multiplier. */
  enemyDamage: number;
  /** Damage a hostile projectile deals to the core. Friendly shots ignore this. */
  coreDamage: number;
  multiplier: number;
  combo: number;
  /** Travel that must accumulate after a release before the shot can be caught again. */
  armDistance: number;
  travel: number;
  ignorePlayerId: number;
  age: number;
  lifetime: number;
  pierce: number;
  ignored: number[];
  warned: [boolean, boolean];
  bounces: boolean;
  alive: boolean;
}

export interface HeldSlot {
  projectileId: number;
  kind: ProjectileKind;
  origin: Origin;
  enemyDamage: number;
  multiplier: number;
  combo: number;
  timer: number;
  pierce: number;
}

export interface Player {
  id: 0 | 1;
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  facingX: number;
  facingZ: number;
  radius: number;
  stun: number;
  stunImmune: number;
  chargeCd: number;
  knockX: number;
  knockZ: number;
  slot: HeldSlot | null;
  /** Projectile ids caught during the current button hold. Blocks idle ping-pong. */
  holdCaught: number[];
  catchHeld: boolean;
}

export interface Enemy {
  id: number;
  archetype: Archetype;
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  facingX: number;
  facingZ: number;
  hp: number;
  maxHp: number;
  radius: number;
  state: string;
  timer: number;
  stateDuration: number;
  attackCd: number;
  guardPhase: number;
  guard: GuardState;
  dashX: number;
  dashZ: number;
  dashLeft: number;
  dashHitCore: boolean;
  knockX: number;
  knockZ: number;
  dying: number;
  /** Rammer's current quarry. Other archetypes leave it at 0. */
  focus: number;
}

export interface Emitter {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  timer: number;
  interval: number;
  maxOrbs: number;
  enabled: boolean;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface WaveSpawn {
  archetype: Archetype;
  x: number;
  z: number;
  facingX: number;
  facingZ: number;
}

export interface WorldState {
  seed: number;
  time: number;
  mode: Mode;
  campaign: boolean;
  roomIndex: number;
  /** Index of the wave currently on the field. */
  waveIndex: number;
  waveTimer: number;
  transition: number;
  tutorial: number;
  bounds: Bounds;
  core: { x: number; z: number; radius: number; hp: number; maxHp: number };
  emitter: Emitter;
  players: [Player, Player];
  enemies: Enemy[];
  projectiles: Projectile[];
  obstacles: Obstacle[];
  /** Remaining waves, including the one already spawned at index 0. */
  waves: WaveSpawn[][];
  nextId: number;
}

export interface PlayerInput {
  moveX: number;
  moveZ: number;
  catch: boolean;
  aimActive: boolean;
  aimX: number;
  aimZ: number;
}

export interface InputFrame {
  players: [PlayerInput, PlayerInput];
}

export type FailReason = 'charge' | 'slot' | 'repeat';

export type SimEvent =
  | { type: 'catch'; playerId: 0 | 1; kind: ProjectileKind; combo: number }
  | { type: 'release'; playerId: 0 | 1; kind: ProjectileKind; combo: number; x: number; z: number }
  | { type: 'catch-failed'; playerId: 0 | 1; reason: FailReason }
  | { type: 'fizzle'; x: number; z: number }
  | { type: 'impact'; x: number; z: number; kind: ProjectileKind; blocked: boolean }
  | { type: 'explosion'; x: number; z: number; friendly: boolean; radius: number }
  | { type: 'stun'; playerId: 0 | 1 }
  | { type: 'core-hit' }
  | { type: 'enemy-hit'; id: number; blocked: boolean }
  | { type: 'enemy-killed'; id: number; archetype: Archetype }
  | { type: 'wall-break'; id: number }
  | { type: 'room-clear'; roomIndex: number }
  | { type: 'room-start'; roomIndex: number }
  | { type: 'victory' }
  | { type: 'defeat' };

export function idlePlayerInput(): PlayerInput {
  return { moveX: 0, moveZ: 0, catch: false, aimActive: false, aimX: 0, aimZ: 0 };
}

export function idleInput(): InputFrame {
  return { players: [idlePlayerInput(), idlePlayerInput()] };
}
