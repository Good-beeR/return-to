import type { Bounds, WaveSpawn } from '../simulation/types';

export interface ObstacleSpec {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  style: 'wall' | 'block' | 'pillar' | 'cracked' | 'cover';
  destructible?: boolean;
}

export interface RoomDef {
  id: string;
  name: string;
  /** Short line under the room name. */
  brief: string;
  bounds: Bounds;
  core: { x: number; z: number };
  players: [{ x: number; z: number }, { x: number; z: number }];
  emitter: { x: number; z: number; dirX: number; dirZ: number };
  obstacles: ObstacleSpec[];
  waves: WaveSpawn[][];
  barrel?: { x: number; z: number; vx: number; vz: number };
}

/**
 * Three rooms, one truth for both the simulation and the set dressing.
 * Coordinates are the XZ floor. North (+Z) is the far side of the screen.
 */
export const ROOMS: RoomDef[] = [
  {
    id: 'sorting',
    name: 'Плита',
    brief: 'Поймай заряд. Он выйдет из напарника.',
    bounds: { minX: -7.2, maxX: 7.2, minZ: -5.3, maxZ: 6.3 },
    core: { x: 0, z: -3.7 },
    players: [
      { x: -1.55, z: -1.35 },
      { x: 1.55, z: -1.35 },
    ],
    emitter: { x: 5.65, z: -3.45, dirX: -1, dirZ: 0.2 },
    obstacles: [],
    waves: [
      [{ archetype: 'shooter', x: -1.7, z: 4.35, facingX: 0.2, facingZ: -1 }],
      [{ archetype: 'shooter', x: 2.55, z: 4.05, facingX: -0.25, facingZ: -1 }],
    ],
  },
  {
    id: 'split',
    name: 'Колодец',
    brief: 'Щит держит фронт. Бейте сбоку или в спину.',
    bounds: { minX: -7.4, maxX: 7.4, minZ: -5.8, maxZ: 7 },
    core: { x: 0, z: -4.15 },
    players: [
      { x: -2.35, z: -2.55 },
      { x: 2.35, z: -2.55 },
    ],
    // Stream crosses the south-east, not the shield's back. Camping the box aims into the block.
    emitter: { x: 6.15, z: -1.15, dirX: -1, dirZ: -0.18 },
    obstacles: [
      { minX: -1.2, maxX: 1.2, minZ: -1.45, maxZ: 1.55, height: 1.45, style: 'block' },
    ],
    waves: [
      [
        { archetype: 'shooter', x: -5.35, z: 2.15, facingX: 0.6, facingZ: -1 },
        { archetype: 'shield', x: 0, z: 4.55, facingX: 0, facingZ: -1 },
      ],
      [{ archetype: 'shield', x: 4.2, z: 4.4, facingX: -0.15, facingZ: -1 }],
    ],
  },
  {
    id: 'archive',
    name: 'Отстойник',
    brief: 'Бомбы, таран и щит. Бочка ломает восточную стену.',
    bounds: { minX: -7.6, maxX: 7.6, minZ: -5.6, maxZ: 6.8 },
    core: { x: 0, z: -4.2 },
    players: [
      { x: -2.05, z: -3.15 },
      { x: 2.05, z: -3.15 },
    ],
    emitter: { x: -6.35, z: -1.45, dirX: 1, dirZ: -0.12 },
    obstacles: [
      { minX: -1.5, maxX: 1.5, minZ: 1.75, maxZ: 2.85, height: 1.2, style: 'cover' },
      { minX: -6.7, maxX: -5.15, minZ: -0.15, maxZ: 2.35, height: 1.85, style: 'pillar' },
      {
        minX: 1.6,
        maxX: 4.85,
        minZ: -0.15,
        maxZ: 2.45,
        height: 1.3,
        style: 'cracked',
        destructible: true,
      },
    ],
    waves: [
      [
        { archetype: 'shield', x: 0, z: 4.45, facingX: 0, facingZ: -1 },
        { archetype: 'bomber', x: 3.35, z: 5.05, facingX: -0.4, facingZ: -1 },
        { archetype: 'rammer', x: -4.35, z: 4.85, facingX: 0.2, facingZ: -1 },
      ],
    ],
    barrel: { x: -4.4, z: -1.55, vx: 1.65, vz: 0 },
  },
];

export const ROOM_COUNT = ROOMS.length;
