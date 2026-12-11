/**
 * Warm rust palette. Structure stays dark and dusty; neon is reserved for
 * the part that does the job — a gauntlet, an eye, a core.
 */

export const PALETTE = {
  /** Ink contour. Warm black, never pure black: it belongs to the dust. */
  ink: 0x140f0b,
  /** Empty space around the table. */
  void: 0x120c08,
  fog: 0x140e09,

  /** Table and obstacles. */
  chassis: 0x3a332c,
  chassisHi: 0x4a423a,
  chassisLo: 0x241f1a,
  well: 0x3d372f,
  panel: 0x413931,
  slab: 0x4a4239,
  trim: 0x6b6055,
  rail: 0x554c43,

  /** Metals. */
  iron: 0x3a3f47,
  ironHi: 0x5a616b,
  steel: 0x8a94a0,
  steelDk: 0x4a5560,

  /** Rust family — the dirty accent. */
  rust: 0xc96a2e,
  rustHi: 0xe8934a,
  rustDk: 0x7e3f1a,

  /** Warm bone. Faces, bellies, painted marks. */
  cream: 0xe8dcc0,
  creamDim: 0xb9ad97,
  ash: 0x8a8378,

  /** Neon. Small and purposeful. */
  acid: 0xa8e82a,
  acidDk: 0x5a7a12,
  magenta: 0xff3d8a,
  magentaDk: 0x8a2456,
  cyan: 0x39d8e8,
  cyanDk: 0x1a7a8a,
  amber: 0xffb703,
  amberDk: 0xb07800,
  gold: 0xffd76a,
  danger: 0xe8543f,
  white: 0xffffff,
} as const;

export const CLEAR = PALETTE.void;

/** Feet sit on the slab tops. The core sits in the darker pad. */
export const PLAY_Y = 0.08;
export const PAD_Y = 0.026;

/** Player identity colours, kept in sync with the HUD. */
export const P1 = PALETTE.amber;
export const P2 = PALETTE.cyan;
