import { describe, expect, it } from 'vitest';
import { earliestPieHit, sweepCircleAabb } from '../../src/game/simulation/math';

describe('continuous collision', () => {
  it('finds the entry into a catch sector along a long segment', () => {
    const half = (55 * Math.PI) / 180;
    const slow = earliestPieHit(0, 3, 0, -1, 0, 0, 0, 1, 1.5, half);
    expect(slow).not.toBeNull();
    expect(slow!).toBeCloseTo(0.375, 2);

    const fast = earliestPieHit(0, 30, 0, -30, 0, 0, 0, 1, 1.5, half);
    expect(fast).not.toBeNull();
    const z = 30 + (-30 - 30) * fast!;
    expect(z).toBeCloseTo(1.5, 1);
  });

  it('misses a sector the segment never enters', () => {
    const half = (55 * Math.PI) / 180;
    expect(earliestPieHit(4, 3, 4, -1, 0, 0, 0, 1, 1.5, half)).toBeNull();
  });

  it('stops a fast circle on a thin wall instead of tunneling', () => {
    const hit = sweepCircleAabb(-2, 0, 6, 0, { minX: 0, maxX: 0.05, minZ: -4, maxZ: 4 }, 0.2);
    expect(hit).not.toBeNull();
    expect(hit!.t).toBeGreaterThan(0);
    expect(hit!.t).toBeLessThan(1);
    const x = -2 + 6 * hit!.t;
    expect(x).toBeLessThan(0.05);
  });
});
