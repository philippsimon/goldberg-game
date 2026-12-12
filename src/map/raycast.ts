/**
 * Voxel ray casting (REQ-025): find the first solid block along a ray
 * using a grid traversal (Amanatides & Woo), so every crossed cell is
 * visited exactly once.
 */

import { isSolid } from './blocks.ts';
import { getBlock, type VoxelWorld } from './model.ts';
import { METERS_PER_STUD, PLATE_HEIGHT } from './scale.ts';

/** How far the player can reach: 5 m at figure scale, in studs. */
export const REACH = 5 / METERS_PER_STUD;

export interface RayHit {
  x: number;
  y: number;
  z: number;
  /** World-space distance from the origin to the entry point. */
  distance: number;
  /** Outward normal of the face the ray entered through. */
  normal: [number, number, number];
}

export function raycastBlock(
  world: VoxelWorld,
  origin: readonly [number, number, number],
  direction: readonly [number, number, number],
  maxDistance: number = REACH,
  /** World units per grid layer (a plate, REQ-028); 1 for cubic voxels. */
  voxelHeight: number = PLATE_HEIGHT,
  /** Which blocks stop the ray; every solid block by default. */
  stops: (id: number) => boolean = isSolid,
): RayHit | null {
  const len = Math.hypot(direction[0], direction[1], direction[2]);
  if (len === 0) return null;
  // Traverse in voxel space; scaling y keeps t equal to world distance.
  const dir: [number, number, number] = [
    direction[0] / len,
    direction[1] / len / voxelHeight,
    direction[2] / len,
  ];
  const start: [number, number, number] = [
    origin[0],
    origin[1] / voxelHeight,
    origin[2],
  ];
  const cell = start.map(Math.floor) as [number, number, number];
  const step = [0, 0, 0];
  const tMax = [Infinity, Infinity, Infinity];
  const tDelta = [Infinity, Infinity, Infinity];
  for (let i = 0; i < 3; i++) {
    const d = dir[i]!;
    if (d > 0) {
      step[i] = 1;
      tMax[i] = (cell[i]! + 1 - start[i]!) / d;
      tDelta[i] = 1 / d;
    } else if (d < 0) {
      step[i] = -1;
      tMax[i] = (start[i]! - cell[i]!) / -d;
      tDelta[i] = -1 / d;
    }
  }
  let normal: [number, number, number] = [0, 0, 0];
  let distance = 0;
  while (distance <= maxDistance) {
    if (stops(getBlock(world, cell[0], cell[1], cell[2]))) {
      return { x: cell[0], y: cell[1], z: cell[2], distance, normal };
    }
    const axis =
      tMax[0]! < tMax[1]!
        ? tMax[0]! < tMax[2]!
          ? 0
          : 2
        : tMax[1]! < tMax[2]!
          ? 1
          : 2;
    distance = tMax[axis]!;
    cell[axis] = cell[axis]! + step[axis]!;
    tMax[axis] = tMax[axis]! + tDelta[axis]!;
    normal = [0, 0, 0];
    normal[axis] = -step[axis]!;
  }
  return null;
}
