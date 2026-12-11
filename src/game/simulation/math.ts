import type { Obstacle } from './types';

export interface SweepHit {
  t: number;
  nx: number;
  nz: number;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function hypot(x: number, z: number): number {
  return Math.hypot(x, z);
}

export function norm(x: number, z: number): { x: number; z: number } | null {
  const l = Math.hypot(x, z);
  if (l < 1e-8) return null;
  return { x: x / l, z: z / l };
}

export function dot(ax: number, az: number, bx: number, bz: number): number {
  return ax * bx + az * bz;
}

export function rotate(x: number, z: number, angle: number): { x: number; z: number } {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: x * c - z * s, z: x * s + z * c };
}

/** Angle of a world-facing vector, measured from +Z toward +X. */
export function facingAngle(fx: number, fz: number): number {
  return Math.atan2(fx, fz);
}

export function fromAngle(angle: number): { x: number; z: number } {
  return { x: Math.sin(angle), z: Math.cos(angle) };
}

export function rotateToward(
  fx: number,
  fz: number,
  tx: number,
  tz: number,
  maxRad: number,
): { x: number; z: number } {
  const desired = norm(tx, tz);
  if (!desired) return { x: fx, z: fz };
  const current = facingAngle(fx, fz);
  const target = facingAngle(desired.x, desired.z);
  let delta = target - current;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  const step = clamp(delta, -maxRad, maxRad);
  return fromAngle(current + step);
}

export function circleHitsCircle(
  x: number,
  z: number,
  r: number,
  cx: number,
  cz: number,
  cr: number,
): boolean {
  const dx = x - cx;
  const dz = z - cz;
  const rad = r + cr;
  return dx * dx + dz * dz <= rad * rad;
}

export function circleHitsAabb(
  x: number,
  z: number,
  r: number,
  box: Pick<Obstacle, 'minX' | 'maxX' | 'minZ' | 'maxZ'>,
): boolean {
  const cx = clamp(x, box.minX, box.maxX);
  const cz = clamp(z, box.minZ, box.maxZ);
  const dx = x - cx;
  const dz = z - cz;
  return dx * dx + dz * dz <= r * r + 1e-8;
}

export function pointInPie(
  x: number,
  z: number,
  ox: number,
  oz: number,
  fx: number,
  fz: number,
  range: number,
  halfAngle: number,
): boolean {
  const dx = x - ox;
  const dz = z - oz;
  const d2 = dx * dx + dz * dz;
  if (d2 > range * range) return false;
  if (d2 < 1e-10) return true;
  const inv = 1 / Math.sqrt(d2);
  const d = dx * inv * fx + dz * inv * fz;
  return d >= Math.cos(halfAngle) - 1e-5;
}

/**
 * Earliest time in [0, 1] when the point traveling from (x0,z0) to (x1,z1)
 * is inside a convex pie slice. Returns 0 when the segment starts inside.
 */
export function earliestPieHit(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  ox: number,
  oz: number,
  fx: number,
  fz: number,
  range: number,
  halfAngle: number,
): number | null {
  const inside = (t: number) => {
    const x = x0 + (x1 - x0) * t;
    const z = z0 + (z1 - z0) * t;
    return pointInPie(x, z, ox, oz, fx, fz, range, halfAngle);
  };
  if (inside(0)) return 0;

  const dx = x1 - x0;
  const dz = z1 - z0;
  const candidates: number[] = [];

  const fx0 = x0 - ox;
  const fz0 = z0 - oz;
  const a = dx * dx + dz * dz;
  const b = 2 * (fx0 * dx + fz0 * dz);
  const c = fx0 * fx0 + fz0 * fz0 - range * range;
  if (a > 1e-12) {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      const t1 = (-b - s) / (2 * a);
      const t2 = (-b + s) / (2 * a);
      if (t1 >= 0 && t1 <= 1) candidates.push(t1);
      if (t2 >= 0 && t2 <= 1) candidates.push(t2);
    }
  }

  const left = rotate(fx, fz, halfAngle);
  const right = rotate(fx, fz, -halfAngle);
  pushRadiusHit(candidates, x0, z0, dx, dz, ox, oz, left.x, left.z, range);
  pushRadiusHit(candidates, x0, z0, dx, dz, ox, oz, right.x, right.z, range);

  candidates.sort((p, q) => p - q);
  for (const t of candidates) {
    const probe = Math.min(1, t + 1e-4);
    if (inside(t) || inside(probe)) return t;
  }
  return null;
}

function pushRadiusHit(
  out: number[],
  x0: number,
  z0: number,
  dx: number,
  dz: number,
  ox: number,
  oz: number,
  ex: number,
  ez: number,
  range: number,
): void {
  const rhsX = ox - x0;
  const rhsZ = oz - z0;
  const denom = ex * dz - dx * ez;
  if (Math.abs(denom) < 1e-10) return;
  const t = (ex * rhsZ - ez * rhsX) / denom;
  const s = (dx * rhsZ - dz * rhsX) / denom;
  if (t >= 0 && t <= 1 && s >= 0 && s <= range) out.push(t);
}

/** Earliest contact of a moving circle against a static circle. t = 0 if already overlapping. */
export function sweepCircleCircle(
  ax: number,
  az: number,
  dx: number,
  dz: number,
  cx: number,
  cz: number,
  radius: number,
): number | null {
  const fx = ax - cx;
  const fz = az - cz;
  const c = fx * fx + fz * fz - radius * radius;
  if (c <= 0) return 0;
  const a = dx * dx + dz * dz;
  if (a < 1e-12) return null;
  const b = 2 * (fx * dx + fz * dz);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t >= 0 && t <= 1) return t;
  return null;
}

/**
 * Swept circle vs solid AABB. Corners are round (true Minkowski sum),
 * so a thin wall cannot be tunneled by checking only the end point.
 */
export function sweepCircleAabb(
  ax: number,
  az: number,
  dx: number,
  dz: number,
  box: Pick<Obstacle, 'minX' | 'maxX' | 'minZ' | 'maxZ'>,
  radius: number,
): SweepHit | null {
  if (circleHitsAabb(ax, az, radius, box)) {
    return { t: 0, ...separationNormal(ax, az, box) };
  }

  let best: SweepHit | null = null;
  const consider = (t: number, nx: number, nz: number) => {
    if (t < 0 || t > 1) return;
    if (!best || t < best.t) best = { t, nx, nz };
  };

  if (dx > 1e-12) {
    const plane = box.minX - radius;
    const t = (plane - ax) / dx;
    const z = az + dz * t;
    if (z >= box.minZ && z <= box.maxZ) consider(t, -1, 0);
  } else if (dx < -1e-12) {
    const plane = box.maxX + radius;
    const t = (plane - ax) / dx;
    const z = az + dz * t;
    if (z >= box.minZ && z <= box.maxZ) consider(t, 1, 0);
  }

  if (dz > 1e-12) {
    const plane = box.minZ - radius;
    const t = (plane - az) / dz;
    const x = ax + dx * t;
    if (x >= box.minX && x <= box.maxX) consider(t, 0, -1);
  } else if (dz < -1e-12) {
    const plane = box.maxZ + radius;
    const t = (plane - az) / dz;
    const x = ax + dx * t;
    if (x >= box.minX && x <= box.maxX) consider(t, 0, 1);
  }

  const corners: Array<[number, number]> = [
    [box.minX, box.minZ],
    [box.minX, box.maxZ],
    [box.maxX, box.minZ],
    [box.maxX, box.maxZ],
  ];
  for (const [cx, cz] of corners) {
    const t = sweepCircleCircle(ax, az, dx, dz, cx, cz, radius);
    if (t === null) continue;
    const px = ax + dx * t;
    const pz = az + dz * t;
    const n = norm(px - cx, pz - cz) ?? { x: 1, z: 0 };
    consider(t, n.x, n.z);
  }

  return best;
}

function separationNormal(
  x: number,
  z: number,
  box: Pick<Obstacle, 'minX' | 'maxX' | 'minZ' | 'maxZ'>,
): { nx: number; nz: number } {
  const cx = clamp(x, box.minX, box.maxX);
  const cz = clamp(z, box.minZ, box.maxZ);
  const n = norm(x - cx, z - cz);
  if (n) return { nx: n.x, nz: n.z };
  const left = x - box.minX;
  const right = box.maxX - x;
  const down = z - box.minZ;
  const up = box.maxZ - z;
  const min = Math.min(left, right, down, up);
  if (min === left) return { nx: -1, nz: 0 };
  if (min === right) return { nx: 1, nz: 0 };
  if (min === down) return { nx: 0, nz: -1 };
  return { nx: 0, nz: 1 };
}

export function moveCircle(
  x: number,
  z: number,
  dx: number,
  dz: number,
  _radius: number,
  blocked: (x: number, z: number) => boolean,
): { x: number; z: number } {
  let nx = x + dx;
  let nz = z;
  if (blocked(nx, nz)) nx = x;
  const trialZ = z + dz;
  if (blocked(nx, trialZ)) nz = z;
  else nz = trialZ;
  if (blocked(nx, nz)) return { x, z };
  return { x: nx, z: nz };
}

/** Stable ordering: earlier time, then lower priority, then lower id. */
export function hitBefore(
  a: { t: number; priority: number; id: number },
  b: { t: number; priority: number; id: number },
): number {
  if (Math.abs(a.t - b.t) > 1e-6) return a.t - b.t;
  if (a.priority !== b.priority) return a.priority - b.priority;
  return a.id - b.id;
}
