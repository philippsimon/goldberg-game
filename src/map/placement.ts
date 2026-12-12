/**
 * Placing pieces (REQ-030): where a piece goes when the player clicks a
 * face, whether it fits, and writing it into the world. Pure so it can be
 * unit-tested.
 */

import { AIR, blockShape } from './blocks.ts';
import { getBlock, inBounds, setBlock, type VoxelWorld } from './model.ts';
import { type Piece, stampPiece } from './pieces.ts';

export interface FaceHit {
  x: number;
  y: number;
  z: number;
  normal: readonly [number, number, number];
}

export interface PieceChoice {
  id: number;
  /** Footprint along x and z after rotation. */
  w: number;
  d: number;
}

/**
 * The piece that would be placed against the hit face, or null if it does
 * not fit. The piece starts in the cell in front of the face and extends
 * away from it; a brick fills the brick row (three aligned plate layers)
 * containing that cell, so a brick on a single plate is refused because
 * the row overlaps the plate. `blocked` rejects extra cases such as the
 * player's body.
 */
export function planPlacement(
  world: VoxelWorld,
  hit: FaceHit,
  choice: PieceChoice,
  platesPerBrick: number,
  blocked: (piece: Piece) => boolean = () => false,
): Piece | null {
  if (choice.id === AIR) return null;
  const [nx, ny, nz] = hit.normal;
  const ax = hit.x + nx;
  const ay = hit.y + ny;
  const az = hit.z + nz;
  const brick = blockShape(choice.id) === 'brick';
  const h = brick ? platesPerBrick : 1;
  const y = brick ? ay - (((ay % h) + h) % h) : ay;
  const piece: Piece = {
    id: choice.id,
    x: nx < 0 ? ax - choice.w + 1 : ax,
    y,
    z: nz < 0 ? az - choice.d + 1 : az,
    w: choice.w,
    h,
    d: choice.d,
  };
  for (let py = piece.y; py < piece.y + h; py++) {
    for (let dz = 0; dz < piece.d; dz++) {
      for (let dx = 0; dx < piece.w; dx++) {
        const x = piece.x + dx;
        const z = piece.z + dz;
        if (!inBounds(world, x, py, z)) return null;
        if (getBlock(world, x, py, z) !== AIR) return null;
      }
    }
  }
  return blocked(piece) ? null : piece;
}

/** Write a planned piece into the world. */
export function placePiece(world: VoxelWorld, piece: Piece): void {
  for (let y = piece.y; y < piece.y + piece.h; y++) {
    for (let dz = 0; dz < piece.d; dz++) {
      for (let dx = 0; dx < piece.w; dx++) {
        setBlock(world, piece.x + dx, y, piece.z + dz, piece.id);
      }
    }
  }
  stampPiece(world, piece);
}
