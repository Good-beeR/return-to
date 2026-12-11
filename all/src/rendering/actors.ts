import * as THREE from 'three';
import {
  beveledPlate,
  diamondPlate,
  diamondPoints,
  diamondRing,
  extrudeHex,
  extrudeOctagon,
  extrudePill,
  hexRingGeo,
  octagonRing,
  pillRingGeo,
} from './extrude';
import type { Geos } from './geos';
import type { Materials } from './materials';
import type { Contours } from './outline';
import { buildEyes } from './eyes';
import { PALETTE } from './palette';

export interface RigFlags {
  moving: boolean;
  catching: boolean;
  windup: number;
  stunned: boolean;
  telegraph: number;
  guardOpen: number;
  dying: number;
}

export interface Rig {
  root: THREE.Group;
  tick: (time: number, flags: RigFlags) => void;
}

/**
 * Every actor is built from the same family of materials: a dark warm hull,
 * a bone-coloured face, one neon accent marking the part that matters.
 * What separates one actor from another is silhouette, not colour.
 */

/* ------------------------------------------------------------------ */
/* P1 · ИСКРА — wide runner, amber accent, heavy gauntlet              */
/* ------------------------------------------------------------------ */

export function buildPip(geos: Geos, mats: Materials, ink: Contours): Rig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const left = pivot(body, -0.2, 0.34, -0.02);
  const right = pivot(body, 0.2, 0.34, -0.02);
  const legH = 0.28;
  const leftLeg = hang(left, geos.extrude('rook_leg', () => beveledPlate(0.13, 0.15, legH, 0.025)), mats.p1Dark, legH);
  const rightLeg = hang(right, geos.extrude('rook_leg', () => beveledPlate(0.13, 0.15, legH, 0.025)), mats.p1Dark, legH);
  solid(leftLeg, geos.extrude('rook_boot', () => beveledPlate(0.17, 0.38, 0.06, 0.02)), mats.sole, 0, -0.02, -0.1, ink);
  solid(rightLeg, geos.extrude('rook_boot', () => beveledPlate(0.17, 0.38, 0.06, 0.02)), mats.sole, 0, -0.02, -0.1, ink);

  solid(body, geos.extrude('rook_torso', () => beveledPlate(0.64, 0.42, 0.42, 0.09)), mats.p1Shell, 0, 0.34, 0, ink);
  solid(body, geos.extrude('rook_chest', () => beveledPlate(0.38, 0.26, 0.09, 0.03)), mats.cream, 0, 0.74, 0.04, ink);
  solid(body, geos.extrude('rook_belt', () => beveledPlate(0.68, 0.46, 0.05, 0.02)), mats.p1Dark, 0, 0.36, 0, ink);
  solid(body, geos.extrude('rook_shoulder', () => beveledPlate(0.19, 0.21, 0.15, 0.03)), mats.p1Dark, -0.4, 0.58, -0.02, ink);

  // Head: a wide bone-coloured dome so the face reads at a glance.
  const head = new THREE.Group();
  head.position.set(0, 0.8, -0.02);
  body.add(head);
  solid(head, geos.extrude('rook_head', () => beveledPlate(0.3, 0.26, 0.2, 0.06)), mats.cream, 0, 0, 0, ink);
  solid(head, geos.extrude('rook_helmet', () => beveledPlate(0.33, 0.29, 0.08, 0.04)), mats.p1Dark, 0, 0.16, 0, ink);
  const eyes = buildEyes(mats, { spacing: 0.075, size: 0.06, forward: 0.13, height: 0.02 });
  head.add(eyes.root);

  // The gauntlet is the readable detail: a big ring with a hot amber core.
  const gauntlet = new THREE.Group();
  gauntlet.position.set(0.48, 0.44, 0.04);
  gauntlet.userData.rest = { x: 0.48, y: 0.44, z: 0.04 };
  body.add(gauntlet);
  solid(gauntlet, geos.extrude('rook_cuff', () => beveledPlate(0.24, 0.22, 0.15, 0.03)), mats.steelDk, 0, 0, 0, ink);
  const ring = solid(gauntlet, geos.extrude('rook_ring', () => hexRingGeo(0.17, 0.17, 0.1, 0.1, 0.1)), mats.steel, 0, 0.15, 0, ink);
  ring.castShadow = false;
  const core = solid(gauntlet, geos.extrude('rook_core', () => extrudeHex(0.11, 0.11, 0.06)), mats.coreAmber, 0, 0.155, 0);
  core.castShadow = false;

  return {
    root,
    tick: (time, flags) => {
      poseCarrier(body, left, right, gauntlet, time, flags);
      ring.rotation.z = time * (flags.catching || flags.windup > 0 ? 5 : 0.8);
      eyes.setAlarm(flags.telegraph || flags.guardOpen);
      eyes.tick(time);
    },
  };
}

/* ------------------------------------------------------------------ */
/* P2 · ВОЛЬТ — tall coat, cyan accent, narrow long arm               */
/* ------------------------------------------------------------------ */

export function buildLumen(geos: Geos, mats: Materials, ink: Contours): Rig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const left = pivot(body, -0.09, 0.3, -0.02);
  const right = pivot(body, 0.09, 0.3, -0.02);
  const legH = 0.26;
  const leftLeg = hang(left, geos.extrude('vesper_leg', () => beveledPlate(0.1, 0.12, legH, 0.016)), mats.p2Dark, legH);
  const rightLeg = hang(right, geos.extrude('vesper_leg', () => beveledPlate(0.1, 0.12, legH, 0.016)), mats.p2Dark, legH);
  solid(leftLeg, geos.extrude('vesper_boot', () => beveledPlate(0.13, 0.22, 0.05, 0.012)), mats.sole, 0, -0.015, 0.03, ink);
  solid(rightLeg, geos.extrude('vesper_boot', () => beveledPlate(0.13, 0.22, 0.05, 0.012)), mats.sole, 0, -0.015, 0.03, ink);

  solid(body, geos.extrude('vesper_coat', () => diamondPlate(0.21, 0.17, 0.88)), mats.p2Shell, 0, 0.22, 0, ink);
  solid(body, geos.extrude('vesper_flap', () => beveledPlate(0.08, 0.09, 0.38, 0.016)), mats.p2Dark, -0.19, 0.32, 0, ink);
  solid(body, geos.extrude('vesper_flap', () => beveledPlate(0.08, 0.09, 0.38, 0.016)), mats.p2Dark, 0.19, 0.32, 0, ink);
  const strap = solid(body, geos.extrude('vesper_strap', () => beveledPlate(0.05, 0.03, 0.36, 0.008)), mats.cream, 0.13, 0.55, 0.08, ink);
  strap.rotation.z = -0.35;

  const head = new THREE.Group();
  head.position.set(0, 1.1, 0);
  body.add(head);
  solid(head, geos.extrude('vesper_collar', () => diamondPlate(0.11, 0.09, 0.07)), mats.p2Dark, 0, -0.04, 0, ink);
  solid(head, geos.extrude('vesper_head', () => extrudeHex(0.1, 0.09, 0.14)), mats.cream, 0, 0.02, 0, ink);
  solid(head, geos.extrude('vesper_hood', () => beveledPlate(0.24, 0.22, 0.06, 0.03)), mats.p2Dark, 0, 0.15, -0.01, ink);
  const eyes = buildEyes(mats, { spacing: 0.055, size: 0.048, forward: 0.08, height: 0.03 });
  head.add(eyes.root);

  // Slimmer gauntlet on the long arm: same idea, different proportion.
  const gauntlet = new THREE.Group();
  gauntlet.position.set(-0.32, 0.5, 0);
  gauntlet.userData.rest = { x: -0.32, y: 0.5, z: 0 };
  body.add(gauntlet);
  solid(gauntlet, geos.extrude('vesper_cuff', () => diamondPlate(0.15, 0.12, 0.09)), mats.hullAccent, 0, 0, 0, ink);
  const ring = solid(gauntlet, geos.extrude('vesper_ring', () => hexRingGeo(0.12, 0.12, 0.07, 0.07, 0.07)), mats.steel, 0, 0.1, 0, ink);
  ring.castShadow = false;
  const core = solid(gauntlet, geos.extrude('vesper_core', () => diamondPlate(0.1, 0.08, 0.05)), mats.coreCyan, 0, 0.1, 0);
  core.castShadow = false;

  return {
    root,
    tick: (time, flags) => {
      poseCarrier(body, left, right, gauntlet, time, flags);
      strap.rotation.z = -0.35 + Math.sin(time * 2.2) * (flags.moving && flags.dying === 0 ? 0.05 : 0.015);
      ring.rotation.z = -time * (flags.catching || flags.windup > 0 ? 4.5 : 0.7);
      eyes.setAlarm(flags.telegraph || flags.guardOpen);
      eyes.tick(time);
    },
  };
}

/* ------------------------------------------------------------------ */
/* Enemies. Four silhouettes, four jobs.                                */
/* ------------------------------------------------------------------ */

/** Shooter: a rust kettle on three legs, one wide eye. Squirts bolts. */
export function buildShooter(geos: Geos, mats: Materials, ink: Contours): Rig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.rotation.x = 0.14;
  root.add(body);

  // Three splayed legs read as "light, hoppy, fragile" from above.
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2 + 0.5;
    const leg = solid(body, geos.extrude('grunt_leg', () => beveledPlate(0.07, 0.07, 0.3, 0.015)), mats.iron, 0, 0.02, 0, ink);
    leg.position.set(Math.cos(angle) * 0.22, 0.14, Math.sin(angle) * 0.22);
    leg.rotation.z = -Math.cos(angle) * 0.55;
    leg.rotation.x = Math.sin(angle) * 0.55;
  }

  const bRx = 0.4;
  const bRz = 0.32;
  const bH = 0.14;
  solid(body, geos.extrude('grunt_body', () => extrudeHex(bRx, bRz, bH)), mats.gruntShell, 0, 0.28, 0, ink);
  solid(
    body,
    geos.extrude('grunt_band', () => hexRingGeo(bRx * 1.02, bRz * 1.02, bRx * 0.72, bRz * 0.72, 0.035)),
    mats.rustDk,
    0,
    0.3,
    0,
    ink,
  );

  // The head is a glass dome with a big eye inside — the shooter aims.
  const head = new THREE.Group();
  head.position.set(0, 0.44, 0);
  body.add(head);
  solid(head, geos.extrude('grunt_dome', () => extrudeHex(0.27, 0.24, 0.24)), mats.glass, 0, 0, 0, ink);
  const eye = solid(head, geos.extrude('grunt_eye', () => extrudeHex(0.13, 0.12, 0.1)), mats.coreRed, 0, 0.04, 0.04);
  eye.castShadow = false;
  solid(head, geos.extrude('grunt_lid', () => extrudeHex(0.29, 0.26, 0.05)), mats.iron, 0, 0.24, 0, ink);

  // Nozzle: the business end, pointing forward.
  const nozzle = solid(body, geos.extrude('grunt_nozzle', () => extrudeHex(0.09, 0.12, 0.16)), mats.steelDk, 0, 0.42, 0.24, ink);
  nozzle.rotation.x = Math.PI / 2;

  return {
    root,
    tick: (time, flags) => {
      const t = flags.telegraph;
      const d = flags.dying;
      const hop = flags.moving && d === 0 ? Math.abs(Math.sin(time * 6)) * 0.06 : Math.sin(time * 2.4) * 0.02;
      body.rotation.x = 0.14 + t * 0.35 + d * 0.4;
      body.position.y = hop - d * 0.16;
      body.scale.set(1 + t * 0.08, 1 - t * 0.06, 1 + t * 0.1);
      eye.position.z = 0.04 + t * 0.08;
      eye.scale.setScalar(1 + t * 0.35 + Math.sin(time * 5) * 0.06);
    },
  };
}

/** Shield: a broad armoured hull with a hinged nose and one red eye. */
export function buildShield(geos: Geos, mats: Materials, ink: Contours): Rig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.rotation.x = 0.08;
  root.add(body);

  const halfX = 0.6;
  const halfZ = 0.5;
  const H = 0.42;
  solid(body, geos.extrude('bulwark_hull', () => diamondPlate(halfX, halfZ, H)), mats.bulwarkShell, 0, 0, 0, ink);
  solid(body, geos.extrude('bulwark_deck', () => diamondPlate(halfX * 0.78, halfZ * 0.76, 0.04)), mats.armor, 0, H + 0.012, 0, ink);
  solid(
    body,
    geos.extrude('bulwark_rim', () => diamondRing(halfX * 0.44, halfZ * 0.42, halfX * 0.76, halfZ * 0.74, 0.014)),
    mats.steel,
    0,
    H + 0.014,
    0,
    ink,
  );

  addFlankPlates(body, geos, mats, ink, halfX, halfZ, H);

  // Hinged nose: the shield opens by dropping it forward.
  const door = new THREE.Group();
  door.position.set(0, H * 0.62, halfZ);
  body.add(door);
  const noseH = H * 0.58;
  solid(door, geos.extrude('bulwark_nose', () => beveledPlate(halfX * 0.58, 0.08, noseH, 0.016)), mats.armor, 0, -noseH * 0.42, 0.05, ink);
  solid(door, geos.extrude('bulwark_pocket', () => beveledPlate(halfX * 0.34, 0.02, noseH * 0.38, 0.006)), mats.recess, 0, -noseH * 0.2, 0.09, ink);
  const eye = solid(door, geos.extrude('bulwark_eye', () => beveledPlate(halfX * 0.28, 0.02, 0.05, 0.006)), mats.coreRed, 0, -0.02, 0.1);
  eye.castShadow = false;
  const pip = solid(body, geos.extrude('bulwark_pip', () => extrudeHex(0.05, 0.05, 0.035)), mats.coreRed, 0, H + 0.08, -0.02);
  pip.castShadow = false;

  return {
    root,
    tick: (time, flags) => {
      const d = flags.dying;
      const open = flags.guardOpen * (1 - d);
      body.rotation.x = 0.08 + d * 0.3;
      body.position.y = Math.sin(time * 2.2) * 0.025 - d * 0.12;
      body.scale.set(1 + open * 0.04, 1, 1);
      door.rotation.x = -open * 1.05;
    },
  };
}

/** Bomber: a squat capsule with a fat fuse on its back. Fat, slow, explosive. */
export function buildBomber(geos: Geos, mats: Materials, ink: Contours): Rig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.rotation.x = 0.1;
  root.add(body);

  const halfL = 0.44;
  const halfW = 0.3;
  const H = 0.38;
  solid(body, geos.extrude('brute_sole', () => extrudePill(halfW * 0.94, halfL * 0.94, 0.04)), mats.sole, 0, 0, 0, ink);
  solid(body, geos.extrude('brute_shell', () => extrudePill(halfW, halfL, H)), mats.bomberShell, 0, 0.02, 0, ink);
  solid(body, geos.extrude('brute_belly', () => extrudePill(halfW * 0.62, halfL * 0.6, H * 0.42)), mats.cream, 0, 0.02, 0, ink);

  // Clamps either side: the bomber carries its payload between them.
  body.add(clamp(geos, mats, ink, -1, halfW));
  body.add(clamp(geos, mats, ink, 1, halfW));

  // The fuse: a fat cylinder with a burning tip. Telegraphs the blast.
  const fuse = new THREE.Group();
  fuse.position.set(0, 0.42, -0.04);
  body.add(fuse);
  const tube = solid(fuse, geos.extrude('brute_fuse', () => extrudePill(0.11, 0.11, 0.22)), mats.iron, 0, 0, 0, ink);
  tube.rotation.z = Math.PI / 2;
  const spark = solid(fuse, geos.extrude('brute_spark', () => extrudeHex(0.07, 0.07, 0.06)), mats.coreRed, 0, 0.24, 0);
  spark.castShadow = false;

  const eyes = buildEyes(mats, { spacing: 0.1, size: 0.062, forward: 0.28, height: 0.16 });
  eyes.root.position.set(0, 0.02, 0.12);
  body.add(eyes.root);

  return {
    root,
    tick: (time, flags) => {
      const t = flags.telegraph;
      const d = flags.dying;
      body.rotation.x = 0.1 + t * 0.22 + d * 0.35;
      body.position.y = (flags.moving && d === 0 ? Math.abs(Math.sin(time * 5)) * 0.05 : Math.sin(time * 2) * 0.02) - d * 0.14;
      body.scale.set(1 + t * 0.06, 1 + t * 0.1, 1);
      spark.scale.setScalar(1 + t * 0.45 + Math.sin(time * 8) * t * 0.08);
      eyes.setAlarm(t);
      eyes.tick(time);
    },
  };
}

/** Rammer: a long low wedge on spider legs. It charges, so it is built to. */
export function buildRammer(geos: Geos, mats: Materials, ink: Contours): Rig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.rotation.x = 0.1;
  root.add(body);

  const L = 1.2;
  const W = 0.48;
  const H = 0.24;
  solid(body, geos.extrude('skiff_hull', () => beveledPlate(W, L, H, 0.05)), mats.rammerShell, 0, 0, 0, ink);
  solid(body, geos.extrude('skiff_deck', () => beveledPlate(W * 0.82, L * 0.78, 0.04, 0.03)), mats.armor, 0, H + 0.004, 0, ink);
  solid(body, geos.extrude('skiff_ridge', () => beveledPlate(W * 0.3, L * 0.52, 0.05, 0.02)), mats.armor, 0, H + 0.035, -0.04, ink);

  // Spider legs: six of them, splayed wide. The silhouette says "fast".
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const leg = solid(body, geos.extrude('skiff_leg', () => beveledPlate(0.05, 0.05, 0.26, 0.012)), mats.iron, 0, 0, 0, ink);
      leg.position.set(side * (W * 0.5 + 0.1), 0.12, -0.34 + i * 0.34);
      leg.rotation.z = side * 0.62;
    }
  }

  const nose = new THREE.Group();
  body.add(nose);
  const noseZ = L * 0.5 - 0.02;
  solid(nose, geos.extrude('skiff_nose', () => beveledPlate(W * 0.72, 0.09, H * 0.88, 0.016)), mats.armor, 0, H * 0.08, noseZ, ink);
  solid(nose, geos.extrude('skiff_pocket', () => beveledPlate(W * 0.42, 0.02, H * 0.42, 0.006)), mats.recess, 0, H * 0.28, noseZ + 0.04, ink);
  const eye = solid(nose, geos.extrude('skiff_eye', () => beveledPlate(W * 0.3, 0.02, 0.045, 0.006)), mats.coreRed, 0, H * 0.3, noseZ + 0.055);
  eye.castShadow = false;

  const eyes = buildEyes(mats, { spacing: 0.11, size: 0.055, forward: 0.38, height: 0.1 });
  eyes.root.position.set(0, 0.04, 0.2);
  body.add(eyes.root);

  return {
    root,
    tick: (time, flags) => {
      const t = flags.telegraph;
      const d = flags.dying;
      const charging = t > 0.55;
      body.rotation.x = 0.1 + t * 0.12 + (d > 0 ? d * 0.25 : charging ? Math.sin(time * 14) * 0.04 : 0);
      body.position.y = (flags.moving && d === 0 ? Math.abs(Math.sin(time * 8)) * 0.04 : Math.sin(time * 2.5) * 0.015) - d * 0.1;
      body.scale.set(charging ? 1.12 : 1, charging ? 0.86 : 1, 1 + t * 0.18);
      nose.position.z = t * 0.16;
      eyes.setAlarm(t > 0.5 ? 1 : 0);
      eyes.tick(time);
    },
  };
}

/* ------------------------------------------------------------------ */
/* Props                                                                */
/* ------------------------------------------------------------------ */

/** The reactor: a stepped plinth holding a hot crystal. */
export function buildCore(
  geos: Geos,
  mats: Materials,
  ink: Contours,
): { root: THREE.Group; glass: THREE.Mesh; light: THREE.PointLight } {
  const root = new THREE.Group();
  solid(root, geos.extrude('node_plinth', () => extrudeOctagon(0.74, 0.1)), mats.iron, 0, 0, 0, ink);
  solid(root, geos.extrude('node_body', () => extrudeOctagon(0.58, 0.16)), mats.hull, 0, 0.1, 0, ink);
  solid(root, geos.extrude('node_rim', () => octagonRing(0.36, 0.62, 0.035)), mats.steel, 0, 0.26, 0, ink);
  solid(root, geos.extrude('node_well', () => extrudeOctagon(0.32, 0.02)), mats.recess, 0, 0.27, 0);

  // Crystal: a faceted gem, the one warm light in the room.
  const glass = solid(root, geos.extrude('node_core', () => extrudeHex(0.17, 0.17, 0.24)), mats.coreAmber, 0, 0.29, 0);
  glass.castShadow = false;

  const light = new THREE.PointLight(PALETTE.amber, 1.6, 3.4, 2);
  light.position.y = 0.44;
  root.add(light);

  return { root, glass, light };
}

/** The reserve spool: a squat drum with a glowing slit. */
export function buildEmitter(geos: Geos, mats: Materials, ink: Contours): { root: THREE.Group; slit: THREE.Mesh } {
  const root = new THREE.Group();
  solid(root, geos.extrude('coil_base', () => beveledPlate(0.74, 0.54, 0.1, 0.04)), mats.rustDk, 0, 0, 0, ink);
  solid(root, geos.extrude('coil_body', () => beveledPlate(0.6, 0.42, 0.3, 0.035)), mats.hull, 0, 0.1, 0, ink);
  solid(root, geos.extrude('coil_lip', () => beveledPlate(0.68, 0.5, 0.04, 0.025)), mats.steel, 0, 0.4, 0, ink);
  for (let i = 0; i < 3; i++) {
    const spool = solid(root, geos.extrude('coil_ring', () => octagonRing(0.11, 0.21, 0.035)), mats.iron, 0, 0.44 + i * 0.045, 0, ink);
    spool.castShadow = false;
  }
  const slit = solid(root, geos.extrude('coil_slit', () => beveledPlate(0.15, 0.02, 0.04, 0.005)), mats.emitterSlit, 0, 0.47, 0.23);
  slit.castShadow = false;
  return { root, slit };
}

export function buildOrb(geos: Geos, mats: Materials, kind: 'hostile' | 'friendly' | 'neutral'): THREE.Group {
  const root = new THREE.Group();
  const mat = kind === 'hostile' ? mats.coreRed : kind === 'friendly' ? mats.coreCyan : mats.coreAmber;
  const core = solid(root, geos.extrude(`orb_${kind}`, () => extrudeHex(0.15, 0.15, 0.11)), mat, 0, -0.05, 0);
  core.castShadow = false;
  const ring = solid(root, geos.extrude('orb_ring', () => hexRingGeo(0.19, 0.19, 0.13, 0.13, 0.02)), mats.steel, 0, 0.04, 0);
  ring.castShadow = false;
  return root;
}

export function buildBomb(geos: Geos, mats: Materials): THREE.Group {
  const root = new THREE.Group();
  solid(root, geos.extrude('bomb_body', () => beveledPlate(0.38, 0.32, 0.24, 0.04)), mats.iron, 0, -0.12, 0);
  solid(root, geos.extrude('bomb_band', () => beveledPlate(0.4, 0.09, 0.055, 0.012)), mats.rust, 0, 0.02, 0);
  const fuse = solid(root, geos.extrude('bomb_fuse', () => extrudeHex(0.065, 0.065, 0.055)), mats.coreRed, 0, 0.12, 0);
  fuse.castShadow = false;
  return root;
}

export function buildBarrel(geos: Geos, mats: Materials): THREE.Group {
  const root = new THREE.Group();
  const spin = new THREE.Group();
  spin.name = 'spin';
  root.add(spin);
  const drum = new THREE.Group();
  drum.rotation.z = Math.PI / 2;
  spin.add(drum);
  const body = solid(drum, geos.extrude('barrel_body', () => extrudeOctagon(0.27, 0.66)), mats.rustDk, 0, -0.33, 0);
  body.castShadow = true;
  for (const y of [-0.17, 0.17]) {
    const hoop = solid(drum, geos.extrude('barrel_hoop', () => octagonRing(0.26, 0.31, 0.045)), mats.steel, 0, y, 0);
    hoop.castShadow = false;
  }
  return root;
}

/* ------------------------------------------------------------------ */
/* Parts                                                                */
/* ------------------------------------------------------------------ */

function addFlankPlates(
  body: THREE.Group,
  geos: Geos,
  mats: Materials,
  ink: Contours,
  halfX: number,
  halfZ: number,
  H: number,
): void {
  const pts = diamondPoints(halfX, halfZ);
  const plateT = 0.06;
  const plateH = H * 0.54;
  const plateY = H * 0.26;
  const standOff = 0.02;
  const onNose = (pt: [number, number]) => pt[1] > halfZ * 0.82;

  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const aNose = onNose(a);
    const bNose = onNose(b);
    if (aNose && bNose) continue;
    const { mx: mx0, my: my0, nx, ny, elen } = edgeMid(a[0], a[1], b[0], b[1]);
    if (elen < 0.12) continue;
    let mx = mx0;
    let my = my0;
    let plateLen = elen * 0.7;
    if (aNose || bNose) {
      plateLen = elen * 0.5;
      const t = aNose ? 0.68 : 0.32;
      mx = a[0] + (b[0] - a[0]) * t;
      my = a[1] + (b[1] - a[1]) * t;
    }
    const nwx = -nx;
    const nwz = ny;
    const wx = -mx + nwx * (standOff + plateT * 0.5);
    const wz = my + nwz * (standOff + plateT * 0.5);
    const yaw = Math.atan2(-nwz, nwx);
    const plate = solid(
      body,
      geos.extrude(`bulwark_plate_${i}_${plateLen.toFixed(3)}`, () => beveledPlate(plateT, plateLen, plateH, 0.012)),
      mats.armor,
      wx,
      plateY,
      wz,
      ink,
    );
    plate.rotation.y = yaw;
    const cap = solid(
      body,
      geos.extrude(`bulwark_cap_${i}_${plateLen.toFixed(3)}`, () => beveledPlate(plateT * 0.86, plateLen * 0.86, 0.02, 0.008)),
      mats.steel,
      wx,
      plateY + plateH * 0.5 + 0.013,
      wz,
      ink,
    );
    cap.rotation.y = yaw;
  }
}

function clamp(geos: Geos, mats: Materials, ink: Contours, sign: -1 | 1, halfW: number): THREE.Group {
  const group = new THREE.Group();
  const cHalfW = 0.1;
  const cHalfL = 0.22;
  const cH = 0.32;
  const side = sign > 0 ? 'r' : 'l';
  solid(group, geos.extrude(`clamp_sole_${side}`, () => extrudePill(cHalfW * 0.92, cHalfL * 0.92, 0.03)), mats.sole, 0, 0, 0, ink);
  solid(group, geos.extrude(`clamp_shell_${side}`, () => extrudePill(cHalfW, cHalfL, cH)), mats.glassDeep, 0, 0.02, 0, ink);
  solid(
    group,
    geos.extrude(`clamp_rim_${side}`, () => pillRingGeo(cHalfW * 0.96, cHalfL * 0.96, cHalfW * 0.62, cHalfL * 0.62, 0.016)),
    mats.steel,
    0,
    0.02 + cH,
    0,
    ink,
  );
  group.position.set(sign * (halfW + 0.03 + cHalfW), 0, -cHalfL * 0.1);
  return group;
}

function edgeMid(ax: number, ay: number, bx: number, by: number) {
  const mx = (ax + bx) * 0.5;
  const my = (ay + by) * 0.5;
  const ex = bx - ax;
  const ey = by - ay;
  let nx = ey;
  let ny = -ex;
  const len = Math.hypot(nx, ny) || 1;
  nx /= len;
  ny /= len;
  if (nx * mx + ny * my < 0) {
    nx = -nx;
    ny = -ny;
  }
  return { mx, my, nx, ny, elen: Math.hypot(ex, ey) };
}

/* ------------------------------------------------------------------ */
/* Posing                                                               */
/* ------------------------------------------------------------------ */

function poseCarrier(
  body: THREE.Group,
  left: THREE.Group,
  right: THREE.Group,
  gauntlet: THREE.Group,
  time: number,
  flags: RigFlags,
): void {
  const restY = (limb: THREE.Group) => limb.userData.restY as number;
  if (flags.dying > 0) {
    left.rotation.x = 0;
    right.rotation.x = 0;
    left.position.y = restY(left);
    right.position.y = restY(right);
    body.rotation.set(flags.dying * 0.8, 0, 0);
    body.position.y = -flags.dying * 0.22;
    body.scale.set(1, 1, 1);
    gauntlet.rotation.x = 0;
    gauntlet.scale.setScalar(1);
    return;
  }
  const pace = flags.moving ? (flags.catching ? 5 : 7.5) : 0;
  stride(left, time, pace, 0);
  stride(right, time, pace, Math.PI);
  const bob = pace === 0 ? Math.sin(time * 2.2) * 0.025 : Math.abs(Math.sin(time * pace)) * 0.09;
  const squash = 1 + (flags.catching ? 0.16 : 0) + flags.windup * 0.1;
  body.position.y = bob;
  body.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
  body.rotation.x = flags.stunned ? Math.sin(time * 16) * 0.18 : flags.moving ? -0.1 : 0;
  body.rotation.z = flags.stunned ? 0.12 : pace === 0 ? 0 : Math.sin(time * pace) * 0.05;
  const present = flags.catching ? 1 : flags.windup;
  const rest = gauntlet.userData.rest as { x: number; y: number; z: number };
  gauntlet.position.set(rest.x, rest.y + present * 0.04, rest.z + present * 0.1);
  gauntlet.rotation.x = -0.55 * present;
  gauntlet.scale.setScalar(1 + present * 0.22);
}

function stride(limb: THREE.Group, time: number, pace: number, phase: number): void {
  const swing = pace === 0 ? 0 : Math.sin(time * pace + phase);
  limb.rotation.x = swing * 0.55;
  limb.position.y = (limb.userData.restY as number) + Math.max(0, -swing) * (pace === 0 ? 0 : 0.11);
}

function pivot(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.userData.restY = y;
  parent.add(group);
  return group;
}

function hang(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, height: number): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = -height;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function solid(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  ink?: Contours,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  if (ink) ink.add(mesh);
  return mesh;
}
