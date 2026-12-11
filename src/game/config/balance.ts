/** Tunable rules. Simulation imports these constants and nothing from rendering. */

export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DELTA = 0.1;
export const MAX_CATCHUP_STEPS = 5;

export const PLAYER = {
  speed: 4.7,
  catchSpeedMul: 0.6,
  radius: 0.36,
  catchRange: 1.48,
  /** Full sector is 110°. */
  catchHalfAngle: (110 / 2) * (Math.PI / 180),
  deviceOffset: 0.5,
  releaseDelay: 0.35,
  chargeCooldown: 1.2,
  stunDuration: 0.34,
  stunImmunity: 0.9,
  knockSpeed: 2.2,
} as const;

export const CATCH = {
  /** Velocity must oppose facing by at least this much (dot threshold). */
  entryDot: -0.2,
  /** After a release, nobody can catch the projectile until it has flown this far. */
  armDistance: 2.05,
  amp: 1.25,
  maxMultiplier: 2,
  /** Below this speed a rolling object is not entering a portal. */
  minSpeed: 0.4,
} as const;

export const CORE = {
  maxHp: 100,
  radius: 0.74,
} as const;

export const ORB = {
  speed: 7.5,
  radius: 0.22,
  coreDamage: 7,
  enemyDamage: 15,
  lifetime: 7,
  emitterSpeed: 2.4,
  emitterEnemyDamage: 10,
  emitterLifetime: 7.5,
  emitterInterval: 3.05,
  emitterMax: 2,
  emitterCoreDamage: 0,
} as const;

export const BOMB = {
  speed: 3.5,
  radius: 0.32,
  blastRadius: 2.15,
  /** Hostile blast against the core. */
  coreDamage: 16,
  /** Friendly blast against each enemy in the radius. */
  enemyDamage: 28,
  lifetime: 11,
} as const;

export const BARREL = {
  radius: 0.44,
  rollSpeed: 1.65,
  launchSpeed: 6.4,
  enemyDamage: 22,
  knock: 2.8,
  /** Launched barrel survives this many solid hits, then breaks. */
  pierce: 1,
} as const;

export const SHOOTER = {
  hp: 34,
  radius: 0.42,
  intro: 1.2,
  telegraph: 0.66,
  recover: 1.55,
  turnRate: 7.5,
} as const;

export const SHIELD = {
  hp: 52,
  radius: 0.58,
  halfAngle: (120 / 2) * (Math.PI / 180),
  turnRate: 48 * (Math.PI / 180),
  openTurnRate: 16 * (Math.PI / 180),
  aimRate: 4.2,
  drift: 0.42,
  holdCoreDistance: 3.35,
  introCd: 2.5,
  telegraph: 0.6,
  recover: 1.2,
  attackGap: 4.3,
  boltSpeed: 5.1,
  boltCoreDamage: 6,
  boltEnemyDamage: 14,
  guardCycle: 6.4,
  guardTelegraphAt: 4.75,
  guardOpenAt: 5.25,
} as const;

export const BOMBER = {
  hp: 34,
  radius: 0.5,
  intro: 1.35,
  telegraph: 0.9,
  recover: 2.25,
  turnRate: 3.2,
} as const;

export const RAMMER = {
  hp: 40,
  radius: 0.5,
  seekSpeed: 2.25,
  dashSpeed: 7.6,
  dashDistance: 3.45,
  introCd: 1.35,
  telegraph: 0.8,
  /** Portion of the telegraph that still tracks the target. */
  trackTime: 0.24,
  recover: 1.45,
  triggerRange: 5.1,
  coreDamage: 9,
  knockSpeed: 3.6,
  turnRate: 6,
} as const;

export const WAVE_PAUSE = 1.2;
export const ROOM_TRANSITION = 1.35;

export const ROOM1 = {
  bounds: { minX: -7.2, maxX: 7.2, minZ: -5.3, maxZ: 6.3 },
} as const;
