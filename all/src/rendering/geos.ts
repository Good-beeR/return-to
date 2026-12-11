import * as THREE from 'three';

/** Shared meshes. Extrusions are cached by key so a room rebuild does not leak. */
export class Geos {
  private readonly owned: THREE.BufferGeometry[] = [];
  private readonly cache = new Map<string, THREE.BufferGeometry>();

  extrude(key: string, build: () => THREE.BufferGeometry): THREE.BufferGeometry {
    const hit = this.cache.get(key);
    if (hit) return hit;
    const geo = build();
    this.cache.set(key, geo);
    return this.keep(geo);
  }

  sector(range: number, half: number): THREE.CircleGeometry {
    return this.keep(new THREE.CircleGeometry(range, 20, -half, half * 2));
  }

  dispose(): void {
    for (const geometry of this.owned) geometry.dispose();
    this.cache.clear();
  }

  private keep<T extends THREE.BufferGeometry>(geometry: T): T {
    this.owned.push(geometry);
    return geometry;
  }
}
