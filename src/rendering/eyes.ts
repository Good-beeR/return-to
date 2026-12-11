import * as THREE from 'three';
import type { Materials } from './materials';

/**
 * Cartoon eyes.
 *
 * A pair of white spheres with a dark pupil, floating slightly in front of
 * the head. They are the cheapest way to make a machine look alive: they
 * blink on their own schedule, they widen when the owner is alarmed, and
 * they drift a little toward whatever the owner is looking at.
 */

export interface EyePair {
  root: THREE.Group;
  /** Left/right pupil offset, in local eye space. */
  setLook: (x: number, y: number) => void;
  /** 0 = calm, 1 = alarmed. Widens the eye and pulls the pupil in. */
  setAlarm: (amount: number) => void;
  tick: (time: number) => void;
}

export function buildEyes(
  mats: Materials,
  options: { spacing?: number; size?: number; forward?: number; height?: number },
): EyePair {
  const spacing = options.spacing ?? 0.13;
  const size = options.size ?? 0.085;
  const forward = options.forward ?? 0.3;
  const height = options.height ?? 0;

  const root = new THREE.Group();

  const whiteGeo = new THREE.SphereGeometry(size, 10, 8);
  const pupilGeo = new THREE.SphereGeometry(size * 0.5, 8, 6);
  const whiteMat = new THREE.MeshBasicMaterial({ color: 0xf6f1e4, toneMapped: false });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x140f0b, toneMapped: false });
  mats.list.push(whiteMat, pupilMat);

  const eyes: Array<{ white: THREE.Mesh; pupil: THREE.Mesh; side: number }> = [];
  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(side * spacing, height, forward);
    root.add(eye);

    const white = new THREE.Mesh(whiteGeo, whiteMat);
    white.scale.set(1, 1.22, 0.62);
    eye.add(white);

    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.position.set(side * 0.012, 0, size * 0.5);
    pupil.scale.z = 0.6;
    eye.add(pupil);

    eyes.push({ white, pupil, side });
  }

  let lookX = 0;
  let lookY = 0;
  let alarm = 0;

  return {
    root,
    setLook: (x, y) => {
      lookX = x;
      lookY = y;
    },
    setAlarm: (amount) => {
      alarm = amount;
    },
    tick: (time) => {
      // Blink: a short squash on a per-eye offset, so the pair never
      // winks in lockstep.
      for (const eye of eyes) {
        const cycle = (time * 0.55 + (eye.side > 0 ? 0.13 : 0)) % 3.4;
        const blink = cycle < 0.12 ? 0.12 : 1;
        const widen = 1 + alarm * 0.18;
        eye.white.scale.set(widen, blink * widen, 1);
        eye.pupil.position.x = eye.side * 0.012 + lookX * size * 0.28;
        eye.pupil.position.y = lookY * size * 0.24;
        eye.pupil.scale.setScalar(1 - alarm * 0.12);
      }
    },
  };
}
