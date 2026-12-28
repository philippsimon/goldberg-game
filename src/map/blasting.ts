/**
 * The hole a tank shot makes (REQ-101): every piece whose middle lies in
 * a ball around the hit, in the ground, walls and roofs; trees that are
 * hit fall as a whole. Deterministic, so in a group game everyone gets
 * the same hole from its middle cell alone.
 */

import { AIR, BLOCK_IDS } from './blocks.ts';
import { FELL_REACH, fellTree } from './felling.ts';
import { getBlock, type VoxelWorld } from './model.ts';
import { type Piece, pieceAt, removePiece } from './pieces.ts';
import { PLATE_HEIGHT, PLATES_PER_BRICK } from './scale.ts';

/** Radius of a hole, studs: about three bricks deep (proposed). */
export const BLAST_RADIUS = 3.6;
/** Largest reach of a piece beyond its middle, cells. */
const MARGIN = 1;
/** Columns this far from the middle must be loaded, studs. */
export const BLAST_REACH = Math.ceil(BLAST_RADIUS) + MARGIN + FELL_REACH;

/** Make the hole around cell (x, y, z); layers up to `floor` stay. */
export function blast(world: VoxelWorld, x: number, y: number, z: number, floor: number): Piece[] {
  const removed: Piece[] = [];
  const side = Math.ceil(BLAST_RADIUS) + MARGIN;
  const layers = Math.ceil(BLAST_RADIUS / PLATE_HEIGHT) + PLATES_PER_BRICK;
  const reaches = (p: Piece): boolean =>
    Math.hypot(p.x + p.w / 2 - x - 0.5, (p.y + p.h / 2 - y - 0.5) * PLATE_HEIGHT, p.z + p.d / 2 - z - 0.5) <= BLAST_RADIUS;
  // The piece that was hit always goes, however large.
  const cells: Array<[number, number, number]> = [[x, y, z]];
  for (let cy = y - layers; cy <= y + layers; cy++) {
    for (let cz = z - side; cz <= z + side; cz++) {
      for (let cx = x - side; cx <= x + side; cx++) cells.push([cx, cy, cz]);
    }
  }
  cells.forEach(([cx, cy, cz], i) => {
    if (cy <= floor || getBlock(world, cx, cy, cz) === AIR) return;
    const piece = pieceAt(world, cx, cy, cz, PLATES_PER_BRICK)!;
    if (piece.y <= floor || (i > 0 && !reaches(piece))) return;
    if (piece.id === BLOCK_IDS.wood) removed.push(...fellTree(world, cx, cy, cz));
    else {
      removePiece(world, cx, cy, cz, PLATES_PER_BRICK);
      removed.push(piece);
    }
  });
  return removed;
}
