/**
 * Pure ground-surface model for REQ-021: per-block ground types colored
 * like the owner-supplied satellite imagery — streets around the campus,
 * the red sports field in the north-west, a paved courtyard, and grass.
 * Coarse approximation only; keep this module free of rendering imports.
 */

import { HALF_SIZE } from './world.ts';

export type GroundType = 'grass' | 'street' | 'paved' | 'sport';

/** Width of the street ring around the map edge, in blocks. */
export const STREET_WIDTH = 3;

interface Area {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Red sports field north-west of the school, next to the sports hall. */
export const SPORT_FIELD: Area = { minX: -28, maxX: -7, minZ: 9, maxZ: 25 };

/** Paved central courtyard/plaza between the buildings. */
export const COURTYARD: Area = { minX: -13, maxX: 20, minZ: -15, maxZ: 7 };

function inArea(a: Area, x: number, z: number): boolean {
  return x >= a.minX && x <= a.maxX && z >= a.minZ && z <= a.maxZ;
}

/**
 * Ground type of the block at grid position (x, z).
 * Blocks span [-HALF_SIZE, HALF_SIZE - 1] on both axes.
 */
export function groundTypeAt(x: number, z: number): GroundType {
  const streetFrom = HALF_SIZE - STREET_WIDTH;
  if (
    x < -streetFrom ||
    x >= streetFrom ||
    z < -streetFrom ||
    z >= streetFrom
  ) {
    return 'street';
  }
  if (inArea(SPORT_FIELD, x, z)) return 'sport';
  if (inArea(COURTYARD, x, z)) return 'paved';
  return 'grass';
}
