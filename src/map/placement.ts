/**
 * Placing pieces (REQ-030): where a piece goes when the player clicks a
 * face, whether it fits, and writing it into the world. Pure so it can be
 * unit-tested.
 */

import { AIR, blockShape, SLOPE_MATERIALS } from './blocks.ts';
import {
  DUPLO_BIT,
  getBlock,
  getShape,
  inBounds,
  inGrid,
  setBlock,
  type VoxelWorld,
} from './model.ts';
import { DUPLO_LAYERS, type Piece, pieceCellId, stampPiece } from './pieces.ts';
import { SLOPE_PIECES, type SlopeDir, type SlopeKind } from './slopes.ts';

export interface FaceHit {
  x: number;
  y: number;
  z: number;
  normal: readonly [number, number, number];
}

export interface PieceChoice {
  id: number;
  /** Footprint along x and z after rotation, in studs. */
  w: number;
  d: number;
  /** A Duplo brick, six plates high (REQ-040). */
  duplo?: boolean;
  /**
   * A slope or ridge brick (REQ-041) falling in direction `dir` over its
   * depth along that axis; `id` must be a slope material, and the size
   * must be one the real part exists in (REQ-042).
   */
  slope?: { dir: SlopeDir; kind: SlopeKind };
}

/** Toy-brick studs per Duplo stud: Duplo pieces sit on this grid. */
const DUPLO_PITCH = 2;
/** Smallest toy piece a Duplo stud holds (REQ-040). */
const MIN_ON_DUPLO = 2;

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
  if (choice.slope) {
    if (SLOPE_MATERIALS.indexOf(choice.id) < 0 || choice.duplo) return null;
    const type = SLOPE_PIECES[choice.slope.kind];
    const alongX = choice.slope.dir < 2;
    const depth = alongX ? choice.w : choice.d;
    const width = alongX ? choice.d : choice.w;
    if (depth !== type.depth || !type.widths.includes(width)) return null;
  }
  const [nx, ny, nz] = hit.normal;
  const ax = hit.x + nx;
  const ay = hit.y + ny;
  const az = hit.z + nz;
  // Duplo rules (REQ-040): Duplo bricks go only onto Duplo studs, outside
  // the grid; on Duplo studs toy pieces need at least 2 x 2 studs. Both
  // snap to the Duplo stud grid.
  const onDuplo = (getShape(world, hit.x, hit.y, hit.z) & DUPLO_BIT) !== 0;
  if (choice.duplo && !(onDuplo && ny === 1)) return null;
  if (onDuplo && !choice.duplo && (ny !== 1 || choice.w < MIN_ON_DUPLO || choice.d < MIN_ON_DUPLO)) {
    return null;
  }
  const brick = blockShape(choice.id) === 'brick';
  const h = choice.duplo ? DUPLO_LAYERS : brick ? platesPerBrick : 1;
  const y = brick || choice.duplo ? ay - (((ay % h) + h) % h) : ay;
  if (choice.duplo && y !== ay) return null;
  const at = (x: number, z: number): Piece => ({
    id: choice.id,
    x,
    y,
    z,
    w: choice.w,
    h,
    d: choice.d,
    ...(choice.duplo ? { duplo: true } : {}),
    ...(choice.slope ? { slope: choice.slope } : {}),
  });
  const fits = (piece: Piece): boolean => {
    for (let py = piece.y; py < piece.y + h; py++) {
      for (let dz = 0; dz < piece.d; dz++) {
        for (let dx = 0; dx < piece.w; dx++) {
          const x = piece.x + dx;
          const z = piece.z + dz;
          if (!inBounds(world, x, py, z)) return false;
          if (choice.duplo && inGrid(world, x, z)) return false;
          if (getBlock(world, x, py, z) !== AIR) return false;
        }
      }
    }
    return !blocked(piece);
  };
  if (!onDuplo) {
    const piece = at(nx < 0 ? ax - choice.w + 1 : ax, nz < 0 ? az - choice.d + 1 : az);
    return fits(piece) ? piece : null;
  }
  // On Duplo studs: the first position on the Duplo stud grid that still
  // covers the aimed stud and fits, nearest first, so a brick slides into
  // a gap of its size.
  const sx = Math.floor(ax / DUPLO_PITCH) * DUPLO_PITCH;
  const sz = Math.floor(az / DUPLO_PITCH) * DUPLO_PITCH;
  const shifts: Array<[number, number]> = [];
  for (let kz = 0; kz < choice.d; kz += DUPLO_PITCH) {
    for (let kx = 0; kx < choice.w; kx += DUPLO_PITCH) shifts.push([kx, kz]);
  }
  shifts.sort((a, b) => a[0] + a[1] - (b[0] + b[1]));
  for (const [kx, kz] of shifts) {
    const piece = at(sx - kx, sz - kz);
    if (fits(piece)) return piece;
  }
  return null;
}

/** Write a planned piece into the world. */
export function placePiece(world: VoxelWorld, piece: Piece): void {
  for (let y = piece.y; y < piece.y + piece.h; y++) {
    for (let dz = 0; dz < piece.d; dz++) {
      for (let dx = 0; dx < piece.w; dx++) {
        setBlock(world, piece.x + dx, y, piece.z + dz, pieceCellId(piece, dx, dz));
      }
    }
  }
  stampPiece(world, piece);
}
