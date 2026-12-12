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
import {
  pieceForms,
  SLOPE_PIECES,
  type SlopeDir,
  slopeId,
  type SlopeKind,
  slopeOf,
  TOP_FORM,
} from './slopes.ts';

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
   * A slope or ridge brick to be placed (REQ-041, REQ-042): `id` is then
   * its plain material; a slope brick falls in direction `dir` over its
   * depth along that axis, a ridge brick (dir 0: ridge along z, falling
   * to -x and +x; dir 2: along x) falls to both sides.
   */
  slope?: { dir: SlopeDir; kind: SlopeKind };
}

/** Block id of the cell at offset (dx, dz) of a piece (REQ-041). */
export function pieceCellId(p: Piece, dx: number, dz: number): number {
  if (!p.slope) return p.id;
  const { dir, kind } = p.slope;
  const material = SLOPE_MATERIALS.indexOf(p.id);
  if (material < 0) return p.id;
  const alongX = dir < 2;
  const forms = pieceForms(kind);
  const k = alongX ? dx : dz;
  if (kind === 'ridge45' || kind === 'ridge25') {
    // The cell at the lower coordinate falls towards it.
    const d = ((alongX ? 0 : 2) + (k === 0 ? 1 : 0)) as SlopeDir;
    return slopeId(material, d, forms[k]!);
  }
  const depth = forms.length;
  const descendsUp = dir === 0 || dir === 2;
  return slopeId(material, dir, forms[descendsUp ? k : depth - 1 - k]!);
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
          // Each slope cell finds its real piece on its own (REQ-042), so a
          // piece may reach into the next chunk; cells outside a real piece
          // stay single (the map builder replaces such cells).
          const x = cx * n - world.sizeX / 2 + lx;
          const z = cz * n - world.sizeZ / 2 + lz;
          const p = slopePieceAt(world, x, y, z, platesPerBrick);
          for (let l = layer; l <= last; l++) {
            const j = at(lx, l, lz);
            assigned[j] = 1;
            shape[j] = p ? packShape(p.w, p.d, x - p.x, z - p.z) : packShape(1, 1, 0, 0);
          }
          continue;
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
      const chunk = world.chunks[cz * world.chunksX + cx];
      if (!chunk) continue;
      tileChunk(world, cx, cz, styleOf, platesPerBrick, seed);
      chunk.tiled = true;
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
  for (const chunk of world.chunks) if (chunk) chunk.tiled = false;
  world.tiler = (w, cx, cz) =>
    tileChunk(w, cx, cz, styleOf, platesPerBrick, recipe.seed);
}


/** Studs across which slope pieces are split on a fixed grid (REQ-042). */
const SLOPE_GRID = 8;

/**
 * The real slope or ridge piece (REQ-042) a slope cell belongs to: its
 * minimum corner and footprint, or null if the cell is part of none.
 * Along the fall line the cells must follow the piece's forms in order;
 * across it, equal neighbouring lines are joined and split into real
 * widths on a fixed 8-stud grid. The answer depends only on nearby cells,
 * so every cell of a piece finds the same piece, in any chunk.
 */
export function slopePieceAt(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
  platesPerBrick: number,
): { x: number; z: number; w: number; d: number } | null {
  const id = getBlock(world, x, y, z);
  const c = slopeOf(id);
  if (!c) return null;
  const [y0] = pieceLayers(id, y, platesPerBrick);
  const alongX = c.dir < 2;
  const cell = (a: number, v: number) => (alongX ? getBlock(world, a, y0, v) : getBlock(world, v, y0, a));
  const a = alongX ? x : z;
  const v = alongX ? z : x;
  const axisDir = (negative: boolean) => ((alongX ? 0 : 2) + (negative ? 1 : 0)) as SlopeDir;
  for (const type of Object.values(SLOPE_PIECES)) {
    const forms = pieceForms(type.kind);
    const ridge = type.run === 0;
    /** Cell ids of the piece in increasing coordinate order. */
    const row = ridge
      ? forms.map((f, k) => slopeId(c.material, axisDir(k === 0), f))
      : (c.dir === 0 || c.dir === 2 ? forms : [...forms].reverse()).map((f) =>
          slopeId(c.material, c.dir, f),
        );
    for (let k = 0; k < row.length; k++) {
      if (row[k] !== id) continue;
      const a0 = a - k;
      const line = (w: number) => row.every((cid, i) => cell(a0 + i, w) === cid);
      if (!line(v)) continue;
      // Equal lines across, within this cell's block of the grid.
      const g0 = Math.floor(v / SLOPE_GRID) * SLOPE_GRID;
      let r0 = v;
      while (r0 > g0 && line(r0 - 1)) r0--;
      let r1 = v;
      while (r1 < g0 + SLOPE_GRID - 1 && line(r1 + 1)) r1++;
      // Split into the widest real widths from the low end.
      let start = r0;
      let found: number | null = null;
      while (start <= r1) {
        const left = r1 - start + 1;
        const w = [...type.widths].reverse().find((ww) => ww <= left);
        if (w === undefined) break;
        if (v < start + w) {
          found = w;
          break;
        }
        start += w;
      }
      if (found === null) continue;
      return alongX
        ? { x: a0, z: start, w: row.length, d: found }
        : { x: start, z: a0, w: found, d: row.length };
    }
  }
  return null;
}

/**
 * Replace slope cells that are part of no real slope or ridge piece
 * (REQ-042) with plain bricks of their material, in x0..x1, z0..z1
 * (inclusive) and rows [yFrom, yTo). Stud rows that end up alone look
 * like a plain brick and stay. Repeats until nothing changes, since a
 * replaced cell can leave a neighbour without its piece.
 */
export function fixSlopeCells(
  world: VoxelWorld,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  yFrom: number,
  yTo: number,
  platesPerBrick: number,
): void {
  const P = platesPerBrick;
  for (let changed = true; changed; ) {
    changed = false;
    for (let y = Math.ceil(yFrom / P) * P; y < yTo; y += P) {
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          const id = getBlock(world, x, y, z);
          const c = slopeOf(id);
          if (!c || c.form === TOP_FORM || slopePieceAt(world, x, y, z, P)) continue;
          for (let p = 0; p < P; p++) setBlock(world, x, y + p, z, materialOf(id));
          changed = true;
        }
      }
    }
  }
}
