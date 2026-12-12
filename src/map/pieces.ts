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

/**
 * How the compiler splits a material into pieces (REQ-029):
 * - large: biggest footprint first (2x4, 2x3, ...), random orientation;
 * - single: 1x1 only;
 * - mixed: a deterministic random mix of all sizes, so rows stagger.
 */
export type PieceStyle = 'large' | 'single' | 'mixed';

/** Styles in code order: 0 mixed, 1 large, 2 single (map file encoding). */
export const PIECE_STYLES: readonly PieceStyle[] = ['mixed', 'large', 'single'];

const LARGEST_FIRST: ReadonlyArray<readonly [number, number]> = [
  [2, 4],
  [2, 3],
  [2, 2],
  [1, 4],
  [1, 3],
  [1, 2],
  [1, 1],
];

/** Deterministic PRNG (mulberry32) so compiled layouts are reproducible. */
export function seededRandom(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Candidate footprints (w along x, d along z) in the order to try. */
function candidates(
  style: PieceStyle,
  rand: () => number,
): Array<readonly [number, number]> {
  const both = (sizes: ReadonlyArray<readonly [number, number]>) =>
    sizes.flatMap(([a, b]) => {
      if (a === b) return [[a, b] as const];
      const pair = [[a, b] as const, [b, a] as const];
      return rand() < 0.5 ? pair : pair.reverse();
    });
  if (style === 'single') return [[1, 1]];
  if (style === 'large') return both(LARGEST_FIRST);
  const shuffled = [...PIECE_SIZES];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  return [...both(shuffled), [1, 1]];
}

/**
 * Split every solid cell of the world into pieces, layer by layer.
 * Plates are tiled per layer; bricks per brick row (three aligned layers,
 * all of the same material). `styleOf` picks the style for a block id.
 */
export function tilePieces(
  world: VoxelWorld,
  styleOf: (id: number) => PieceStyle,
  platesPerBrick: number,
  seed = 1,
): void {
  world.shape.fill(0);
  const hx = world.sizeX / 2;
  const hz = world.sizeZ / 2;
  const assigned = new Uint8Array(world.data.length);
  const idx = (x: number, y: number, z: number): number =>
    (y * world.sizeZ + (z + hz)) * world.sizeX + (x + hx);
  for (let y = 0; y < world.height; y++) {
    const rand = seededRandom(seed * 7919 + y * 104729);
    for (let z = -hz; z < hz; z++) {
      for (let x = -hx; x < hx; x++) {
        if (assigned[idx(x, y, z)]) continue;
        const id = getBlock(world, x, y, z);
        if (id === AIR) continue;
        const [from, to] = pieceLayers(id, y, platesPerBrick);
        if (from !== y) continue; // Brick rows are tiled at their base.
        const fits = (w: number, d: number): boolean => {
          if (x + w > hx || z + d > hz) return false;
          for (let py = from; py <= to; py++) {
            for (let dz = 0; dz < d; dz++) {
              for (let dx = 0; dx < w; dx++) {
                if (assigned[idx(x + dx, py, z + dz)]) return false;
                if (getBlock(world, x + dx, py, z + dz) !== id) return false;
              }
            }
          }
          return true;
        };
        const [w, d] = candidates(styleOf(id), rand).find(([cw, cd]) =>
          fits(cw, cd),
        ) ?? [1, 1];
        const piece = { id, x, y: from, z, w, h: to - from + 1, d };
        stampPiece(world, piece);
        for (let py = from; py <= to; py++) {
          for (let dz = 0; dz < d; dz++) {
            for (let dx = 0; dx < w; dx++) assigned[idx(x + dx, py, z + dz)] = 1;
          }
        }
      }
    }
  }
}

/** Lay out pieces from the world's stored recipe (if any). */
export function applyPieceRecipe(world: VoxelWorld, platesPerBrick: number): void {
  const recipe = world.pieceRecipe;
  if (!recipe) return;
  tilePieces(
    world,
    (id) => PIECE_STYLES[recipe.styles[id] ?? 0] ?? 'mixed',
    platesPerBrick,
    recipe.seed,
  );
}
