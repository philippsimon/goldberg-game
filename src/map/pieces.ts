/**
 * Multi-stud pieces (REQ-029). Each cell stores its piece footprint in one
 * byte: width - 1 (x, 2 bits), depth - 1 (z, 2 bits), and the cell's
 * offset inside the piece (dx, dz, 2 bits each). Height comes from the
 * block shape: a plate is one layer, a brick three aligned layers.
 */

import { AIR, pieceLayers } from './blocks.ts';
import {
  getBlock,
  getShape,
  setBlock,
  setShape,
  type VoxelWorld,
} from './model.ts';

/** Footprints a piece may have (either orientation). */
export const PIECE_SIZES: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [1, 2],
  [1, 3],
  [1, 4],
  [2, 2],
  [2, 3],
  [2, 4],
];

export interface PieceCell {
  w: number;
  d: number;
  dx: number;
  dz: number;
}

export function packShape(w: number, d: number, dx: number, dz: number): number {
  return ((w - 1) & 3) | (((d - 1) & 3) << 2) | ((dx & 3) << 4) | ((dz & 3) << 6);
}

export function unpackShape(shape: number): PieceCell {
  return {
    w: (shape & 3) + 1,
    d: ((shape >> 2) & 3) + 1,
    dx: (shape >> 4) & 3,
    dz: (shape >> 6) & 3,
  };
}

export interface Piece {
  id: number;
  /** Minimum corner (inclusive) and size in cells/layers. */
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
}

/** The piece containing cell (x, y, z), or null for air. */
export function pieceAt(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
  platesPerBrick: number,
): Piece | null {
  const id = getBlock(world, x, y, z);
  if (id === AIR) return null;
  const c = unpackShape(getShape(world, x, y, z));
  const [from, to] = pieceLayers(id, y, platesPerBrick);
  return { id, x: x - c.dx, y: from, z: z - c.dz, w: c.w, h: to - from + 1, d: c.d };
}

/** Whether two cells belong to the same piece. */
export function samePiece(
  world: VoxelWorld,
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  platesPerBrick: number,
): boolean {
  const pa = pieceAt(world, a[0], a[1], a[2], platesPerBrick);
  const pb = pieceAt(world, b[0], b[1], b[2], platesPerBrick);
  return (
    pa !== null &&
    pb !== null &&
    pa.id === pb.id &&
    pa.x === pb.x &&
    pa.y === pb.y &&
    pa.z === pb.z
  );
}

/** Mark the cells of a piece with its footprint (block ids set elsewhere). */
export function stampPiece(world: VoxelWorld, p: Piece): void {
  for (let y = p.y; y < p.y + p.h; y++) {
    for (let dz = 0; dz < p.d; dz++) {
      for (let dx = 0; dx < p.w; dx++) {
        setShape(world, p.x + dx, y, p.z + dz, packShape(p.w, p.d, dx, dz));
      }
    }
  }
}

/** Remove a whole piece; returns it, or null if the cell was air. */
export function removePiece(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
  platesPerBrick: number,
): Piece | null {
  const p = pieceAt(world, x, y, z, platesPerBrick);
  if (!p) return null;
  for (let py = p.y; py < p.y + p.h; py++) {
    for (let dz = 0; dz < p.d; dz++) {
      for (let dx = 0; dx < p.w; dx++) {
        setBlock(world, p.x + dx, py, p.z + dz, AIR);
        setShape(world, p.x + dx, py, p.z + dz, 0);
      }
    }
  }
  return p;
}
