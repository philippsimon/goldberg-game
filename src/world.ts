/**
 * Pure world model for the first version (REQ-019): one flat, bounded map.
 * Keep this module free of rendering/DOM imports so it stays unit-testable.
 */

/** Map edge length in blocks; one block is one world unit. */
export const WORLD_SIZE = 64;

/** Camera height above the ground surface, in blocks. */
export const EYE_HEIGHT = 1.7;

/** Minimum distance the player keeps from the map edge, in blocks. */
export const EDGE_MARGIN = 0.5;

/** Horizontal walking speed in blocks per second. */
export const WALK_SPEED = 4.3;

/** Half the map edge length; the map spans [-HALF_SIZE, HALF_SIZE] on x and z. */
export const HALF_SIZE = WORLD_SIZE / 2;

/** Ground surface height of the flat map. The ground top sits at y = 0. */
export function groundHeight(_x: number, _z: number): number {
  return 0;
}

/** Clamp a horizontal position so the player stays inside the map bounds. */
export function clampToWorld(
  x: number,
  z: number,
  margin: number = EDGE_MARGIN,
): { x: number; z: number } {
  const limit = HALF_SIZE - margin;
  return {
    x: Math.min(limit, Math.max(-limit, x)),
    z: Math.min(limit, Math.max(-limit, z)),
  };
}
