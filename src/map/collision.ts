/**
 * Grid-based player collision: the player is a square of the given
 * radius standing on the walking surface; a move is blocked when a
 * solid voxel occupies either body layer (feet or head) at the target.
 * Axis-separated resolution lets the player slide along walls.
 */

import { isSolid } from './blocks.ts';
import { getBlock, type VoxelWorld } from './model.ts';

/** Horizontal collision radius of the player, in blocks. */
export const PLAYER_RADIUS = 0.35;

/** Body layers above the walking surface that must be free. */
const BODY_LAYERS = 2;

function blockedAt(
  world: VoxelWorld,
  x: number,
  z: number,
  radius: number,
): boolean {
  const minX = Math.floor(x - radius);
  const maxX = Math.floor(x + radius);
  const minZ = Math.floor(z - radius);
  const maxZ = Math.floor(z + radius);
  for (let bx = minX; bx <= maxX; bx++) {
    for (let bz = minZ; bz <= maxZ; bz++) {
      for (let dy = 0; dy < BODY_LAYERS; dy++) {
        if (isSolid(getBlock(world, bx, world.groundTop + dy, bz))) {
          return true;
        }
      }
    }
  }
  return false;
}

export function resolveCollision(
  world: VoxelWorld,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  radius: number = PLAYER_RADIUS,
): { x: number; z: number } {
  const x = blockedAt(world, toX, fromZ, radius) ? fromX : toX;
  const z = blockedAt(world, x, toZ, radius) ? fromZ : toZ;
  return { x, z };
}
