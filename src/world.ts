/**
 * Pure movement-bounds model. The voxel world itself lives in src/map/.
 */

/** Default map edge length in blocks; one block is one meter. */
export const WORLD_SIZE = 64;

/** Camera height above the walking surface, in blocks. */
export const EYE_HEIGHT = 1.7;

/** Minimum distance the player keeps from the map edge, in blocks. */
export const EDGE_MARGIN = 0.5;

/** Horizontal walking speed in blocks per second. */
export const WALK_SPEED = 4.3;

/** Half the default map edge length. */
export const HALF_SIZE = WORLD_SIZE / 2;

/** Clamp a horizontal position so the player stays inside the map bounds. */
export function clampToWorld(
  x: number,
  z: number,
  margin: number = EDGE_MARGIN,
  half: number = HALF_SIZE,
): { x: number; z: number } {
  const limit = half - margin;
  return {
    x: Math.min(limit, Math.max(-limit, x)),
    z: Math.min(limit, Math.max(-limit, z)),
  };
}
