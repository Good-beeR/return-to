import * as THREE from 'three';
import type { Materials } from './materials';

/**
 * Ink contour.
 *
 * The style of the reference: a black border drawn around every solid,
 * with a live "boiling" line — the border never holds still, it pulses a
 * couple of percent, the way a hand-drawn stroke shivers.
 *
 * The contour is a back-side shell scaled up from the mesh. Scaling about
 * the mesh origin gives an even border for centred shapes; for a mesh built
 * off-centre the caller passes an anchor so the border grows both ways.
 *
 * Outlines are a deliberate cost: each one is another draw call. So only
 * the pieces that carry the silhouette get one.
 */

export interface ContourOptions {
  /** Border thickness as a fraction of the mesh size. */
  width?: number;
  /**
   * Point the border grows around, in the mesh's local space. Leave unset
   * for shapes whose origin already sits in the middle.
   */
  anchor?: THREE.Vector3;
  /** Skip the boiling animation — pooled props and tiny details. */
  still?: boolean;
}

interface Boil {
  shell: THREE.Mesh;
  base: number;
  phase: number;
  seed: number;
}

export class Contours {
  private readonly shells: Boil[] = [];

  constructor(private readonly mats: Materials) {}

  /**
   * Wraps `mesh` in an ink shell and returns it. The shell is a child, so
   * it inherits every transform of the mesh it outlines.
   */
  add(mesh: THREE.Mesh, options: ContourOptions = {}): THREE.Mesh {
    const width = options.width ?? 0.06;
    const scale = 1 + width;
    const shell = new THREE.Mesh(mesh.geometry, this.mats.outline);
    shell.castShadow = false;
    shell.receiveShadow = false;
    shell.renderOrder = (mesh.renderOrder ?? 0) - 1;

    // Grow around the anchor instead of the origin: the geometry has to be
    // pulled back by the anchor's own share of the growth.
    const anchor = options.anchor;
    if (anchor) {
      shell.position.set(-anchor.x * width, -anchor.y * width, -anchor.z * width);
    }
    shell.scale.setScalar(scale);

    mesh.add(shell);
    if (!options.still) {
      this.shells.push({
        shell,
        base: scale,
        phase: this.shells.length * 1.618,
        seed: this.shells.length * 0.37,
      });
    }
    return shell;
  }

  /** Advances the boiling. Cheap enough to call every frame. */
  tick(time: number): void {
    for (const boil of this.shells) {
      const wobble =
        1 + Math.sin(time * 2.3 + boil.phase) * 0.022 + Math.sin(time * 5.7 + boil.seed) * 0.008;
      boil.shell.scale.setScalar(boil.base * wobble);
    }
  }

  clear(): void {
    this.shells.length = 0;
  }

  get count(): number {
    return this.shells.length;
  }
}
