/**
 * Distance level planning (REQ-037). Pure so it can be unit-tested.
 *
 * - near: per 16x16 chunk, full pieces (studs per REQ-031);
 * - mid: per MID_TILE x MID_TILE tile, Duplo-size boxes (MID_FACTOR);
 * - far: per FAR_TILE x FAR_TILE tile, big boxes (FAR_FACTOR), always on.
 * A coarser mesh leaves out the parts a finer level already draws.
 */

import { CHUNK_SIZE } from '../map/model.ts';

export const MID_TILE = 64;
export const FAR_TILE = 256;
/** Studs per Duplo-size box edge. */
export const MID_FACTOR = 2;
/** Studs per big box edge. */
export const FAR_FACTOR = 8;
/** Horizon level over the surroundings (REQ-038). */
export const HORIZON_TILE = 1024;
export const HORIZON_FACTOR = 32;

/** Proposed distances (studs) of the near and middle levels. */
export interface LevelDistances {
  near: number;
  mid: number;
}

/**
 * Horizontal distance from a point (centered world coordinates) to a
 * square of the grid (minimum corner gx, gz; 0 when inside).
 */
export function squareDistance(
  sizeX: number,
  sizeZ: number,
  gx: number,
  gz: number,
  size: number,
  x: number,
  z: number,
): number {
  const x0 = gx - sizeX / 2;
  const z0 = gz - sizeZ / 2;
  const dx = Math.max(x0 - x, 0, x - (x0 + size));
  const dz = Math.max(z0 - z, 0, z - (z0 + size));
  return Math.hypot(dx, dz);
}

export interface Square {
  /** Grid indices in units of `size`. */
  i: number;
  j: number;
  key: string;
  distance: number;
}

/**
 * Squares of `size` studs within `radius` of a point, nearest first.
 */
export function squaresWithin(
  sizeX: number,
  sizeZ: number,
  size: number,
  x: number,
  z: number,
  radius: number,
): Square[] {
  const ni = Math.ceil(sizeX / size);
  const nj = Math.ceil(sizeZ / size);
  const gx = x + sizeX / 2;
  const gz = z + sizeZ / 2;
  const i0 = Math.max(0, Math.floor((gx - radius) / size));
  const i1 = Math.min(ni - 1, Math.floor((gx + radius) / size));
  const j0 = Math.max(0, Math.floor((gz - radius) / size));
  const j1 = Math.min(nj - 1, Math.floor((gz + radius) / size));
  const out: Square[] = [];
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const distance = squareDistance(sizeX, sizeZ, i * size, j * size, size, x, z);
      if (distance <= radius) out.push({ i, j, key: `${i},${j}`, distance });
    }
  }
  return out.sort((a, b) => a.distance - b.distance);
}

/** Key of the tile of `tile` studs holding chunk (cx, cz). */
export function tileOfChunk(cx: number, cz: number, tile: number): string {
  const per = tile / CHUNK_SIZE;
  return `${Math.floor(cx / per)},${Math.floor(cz / per)}`;
}

/** Key of the tile of `tile` studs holding a smaller tile (i, j) of `small`. */
export function tileOfTile(i: number, j: number, small: number, tile: number): string {
  const per = tile / small;
  return `${Math.floor(i / per)},${Math.floor(j / per)}`;
}
