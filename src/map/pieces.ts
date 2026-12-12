/**
 * Multi-stud pieces (REQ-029). Each cell stores its piece footprint in 16
 * bits: width - 1 (x, 3 bits), depth - 1 (z, 3 bits), the cell's offset
 * inside the piece (dx, dz, 3 bits each) and a Duplo flag (REQ-040).
 * Height comes from the block shape: a plate is one layer, a brick three
 * aligned layers, and a Duplo brick six.
 */

import { AIR, isSlope, materialOf, pieceLayers, SLOPE_MATERIALS } from './blocks.ts';
import {
  CHUNK_SIZE,
  chunkAt,
  DUPLO_BIT,
  getBlock,
  getShape,
  setBlock,
  setShape,
  type VoxelWorld,
} from './model.ts';
import { isRidge, ridgeForm, runOf, type SlopeDir, slopeForm, slopeId, slopeOf } from './slopes.ts';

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
  /** A Duplo brick: six plates high on a six-plate grid (REQ-040). */
  duplo: boolean;
}

/** Plates per Duplo brick (two toy bricks). */
export const DUPLO_LAYERS = 6;

export function packShape(w: number, d: number, dx: number, dz: number, duplo = false): number {
  return (
    ((w - 1) & 7) |
    (((d - 1) & 7) << 3) |
    ((dx & 7) << 6) |
    ((dz & 7) << 9) |
    (duplo ? DUPLO_BIT : 0)
  );
}

export function unpackShape(shape: number): PieceCell {
  return {
    w: (shape & 7) + 1,
    d: ((shape >> 3) & 7) + 1,
    dx: (shape >> 6) & 7,
    dz: (shape >> 9) & 7,
    duplo: (shape & DUPLO_BIT) !== 0,
  };
}

/** First and last layer of the piece holding a cell (REQ-028, REQ-040). */
export function cellLayers(
  id: number,
  shape: number,
  y: number,
  platesPerBrick: number,
): [number, number] {
  if (shape & DUPLO_BIT) {
    const from = y - (((y % DUPLO_LAYERS) + DUPLO_LAYERS) % DUPLO_LAYERS);
    return [from, from + DUPLO_LAYERS - 1];
  }
  return pieceLayers(id, y, platesPerBrick);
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
  /** A Duplo brick (REQ-040). */
  duplo?: boolean;
  /**
   * A slope or ridge brick to be placed (REQ-041): `id` is then its plain
   * material, the brick falls in direction `dir` over its whole length
   * along that axis (one to three studs).
   */
  slope?: { dir: SlopeDir; ridge: boolean };
}

/** Block id of the cell at offset (dx, dz) of a piece (REQ-041). */
export function pieceCellId(p: Piece, dx: number, dz: number): number {
  if (!p.slope) return p.id;
  const { dir, ridge } = p.slope;
  const material = SLOPE_MATERIALS.indexOf(p.id);
  if (material < 0) return p.id;
  const alongX = dir < 2;
  const run = alongX ? p.w : p.d;
  if (ridge) return slopeId(material, dir, ridgeForm(run));
  const k = alongX ? dx : dz;
  const descendsUp = dir === 0 || dir === 2;
  return slopeId(material, dir, slopeForm(run, descendsUp ? k : run - 1 - k));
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
  const shape = getShape(world, x, y, z);
  const c = unpackShape(shape);
  const [from, to] = cellLayers(id, shape, y, platesPerBrick);
  return {
    id,
    x: x - c.dx,
    y: from,
    z: z - c.dz,
    w: c.w,
    h: to - from + 1,
    d: c.d,
    ...(c.duplo ? { duplo: true } : {}),
  };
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
    materialOf(pa.id) === materialOf(pb.id) &&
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
        setShape(world, p.x + dx, y, p.z + dz, packShape(p.w, p.d, dx, dz, p.duplo));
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
 * Split the solid cells of one chunk's stored window into pieces, layer by
 * layer. Plates are tiled per layer; bricks per brick row (three aligned
 * layers, all of the same material). Pieces stay inside the chunk, so
 * chunks can be tiled lazily in any order (REQ-037). Cells below the
 * window keep the 1x1 default.
 */
export function tileChunk(
  world: VoxelWorld,
  cx: number,
  cz: number,
  styleOf: (id: number) => PieceStyle,
  platesPerBrick: number,
  seed = 1,
): void {
  const chunk = chunkAt(world, cx, cz);
  if (!chunk || chunk.layers === 0) return;
  const { base, layers, data, shape } = chunk;
  shape.fill(0);
  const n = CHUNK_SIZE;
  const maxX = Math.min(n, world.sizeX - cx * n);
  const maxZ = Math.min(n, world.sizeZ - cz * n);
  const assigned = new Uint8Array(data.length);
  const at = (lx: number, layer: number, lz: number): number =>
    (layer * n + lz) * n + lx;
  const chunkSeed = Math.imul(cz * world.chunksX + cx + 1, 15485863);
  for (let layer = 0; layer < layers; layer++) {
    const y = base + layer;
    const rand = seededRandom(seed * 7919 + y * 104729 + chunkSeed);
    for (let lz = 0; lz < maxZ; lz++) {
      for (let lx = 0; lx < maxX; lx++) {
        const i = at(lx, layer, lz);
        if (assigned[i]) continue;
        const id = data[i]!;
        if (id === AIR) continue;
        const [from, to] = pieceLayers(id, y, platesPerBrick);
        if (from !== y) continue; // Brick rows are tiled at their base.
        const last = to - base;
        if (last >= layers) continue; // Cut by the window top: stays 1x1.
        const fits = (w: number, d: number): boolean => {
          if (lx + w > maxX || lz + d > maxZ) return false;
          for (let l = layer; l <= last; l++) {
            for (let dz = 0; dz < d; dz++) {
              for (let dx = 0; dx < w; dx++) {
                const j = at(lx + dx, l, lz + dz);
                if (assigned[j] || data[j] !== id) return false;
              }
            }
          }
          return true;
        };
        let w: number;
        let d: number;
        if (isSlope(id)) {
          [w, d] = slopeFootprint(id, (dx, dz, cell) => {
            if (lx + dx >= maxX || lz + dz >= maxZ) return false;
            for (let l = layer; l <= last; l++) {
              const j = at(lx + dx, l, lz + dz);
              if (assigned[j] || data[j] !== cell) return false;
            }
            return true;
          });
        } else {
          [w, d] = candidates(styleOf(id), rand).find(([cw, cd]) => fits(cw, cd)) ?? [1, 1];
        }
        for (let l = layer; l <= last; l++) {
          for (let dz = 0; dz < d; dz++) {
            for (let dx = 0; dx < w; dx++) {
              const j = at(lx + dx, l, lz + dz);
              assigned[j] = 1;
              shape[j] = packShape(w, d, dx, dz);
            }
          }
        }
      }
    }
  }
}

/**
 * Footprint of a slope brick starting at a cell (REQ-041): along the slope
 * it covers the whole run when all its cells follow in order, else one
 * cell; across the slope it reaches up to four studs of equal cells.
 * `free(dx, dz, id)` says whether the cell at that offset holds `id` and
 * is still unassigned.
 */
export function slopeFootprint(
  id: number,
  free: (dx: number, dz: number, id: number) => boolean,
): [number, number] {
  const c = slopeOf(id)!;
  const alongX = c.dir < 2;
  const descendsUp = c.dir === 0 || c.dir === 2;
  const { run, seg } = runOf(c.form);
  /** Cell ids of the run in increasing coordinate order. */
  let row = [id];
  if (!isRidge(c.form) && run > 1 && seg === (descendsUp ? 0 : run - 1)) {
    const ids = Array.from({ length: run }, (_, k) =>
      slopeId(c.material, c.dir, slopeForm(run, descendsUp ? k : run - 1 - k)),
    );
    const at = (k: number) => (alongX ? free(k, 0, ids[k]!) : free(0, k, ids[k]!));
    if (ids.every((_, k) => at(k))) row = ids;
  }
  let across = 1;
  while (across < 4) {
    const ok = row.every((cell, k) => (alongX ? free(k, across, cell) : free(across, k, cell)));
    if (!ok) break;
    across++;
  }
  return alongX ? [row.length, across] : [across, row.length];
}

/** Style for a block id from a stored recipe. */
function recipeStyle(styles: Uint8Array): (id: number) => PieceStyle {
  return (id) => PIECE_STYLES[styles[id] ?? 0] ?? 'mixed';
}

/**
 * Tile every chunk now with the given styles (tests and tools); the game
 * uses the lazy tiler installed by applyPieceRecipe instead.
 */
export function tilePieces(
  world: VoxelWorld,
  styleOf: (id: number) => PieceStyle,
  platesPerBrick: number,
  seed = 1,
): void {
  for (let cz = 0; cz < world.chunksZ; cz++) {
    for (let cx = 0; cx < world.chunksX; cx++) {
      tileChunk(world, cx, cz, styleOf, platesPerBrick, seed);
      world.chunks[cz * world.chunksX + cx]!.tiled = true;
    }
  }
}

/**
 * Install the lazy piece tiler for the world's stored recipe (if any):
 * each chunk is laid out the first time its pieces are read or changed.
 */
export function applyPieceRecipe(world: VoxelWorld, platesPerBrick: number): void {
  const recipe = world.pieceRecipe;
  if (!recipe) return;
  const styleOf = recipeStyle(recipe.styles);
  for (const chunk of world.chunks) chunk.tiled = false;
  world.tiler = (w, cx, cz) =>
    tileChunk(w, cx, cz, styleOf, platesPerBrick, recipe.seed);
}
