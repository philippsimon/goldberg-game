/**
 * Voxel world container (REQ-037): the map is split into 16 x 16 column
 * chunks, and each chunk stores only a vertical window of plate layers.
 * Everything below a chunk's window is its `fill` block (for example
 * earth), everything above is air; neither costs memory. Writing outside
 * the window grows it.
 *
 * World x/z coordinates are centered (x in [-sizeX/2, sizeX/2)), y >= 0.
 * `groundTop` is the y level of the walking surface at the spawn point.
 */

import { AIR } from './blocks.ts';

/** Chunk edge length in studs (columns). */
export const CHUNK_SIZE = 16;
const AREA = CHUNK_SIZE * CHUNK_SIZE;
/** Extra layers allocated when a window grows, to avoid many copies. */
const GROW_SLACK = 4;

export interface Chunk {
  /** First stored layer. */
  base: number;
  /** Number of stored layers. */
  layers: number;
  /** Block id of every layer below `base`. */
  fill: number;
  /** Block ids, index ((y - base) * 16 + lz) * 16 + lx. */
  data: Uint8Array;
  /** Packed piece footprint per stored cell (REQ-029); 0 means 1x1. */
  shape: Uint8Array;
  /** Whether the world's piece tiler has laid out this chunk's pieces. */
  tiled: boolean;
}

export interface VoxelWorld {
  sizeX: number;
  sizeZ: number;
  height: number;
  groundTop: number;
  /** Chunks in x-major rows: index cz * chunksX + cx. */
  chunks: Chunk[];
  chunksX: number;
  chunksZ: number;
  /**
   * How pieces were laid out (REQ-029): seed and a style code per block id
   * (index = id; 0 mixed, 1 large, 2 single). Stored in the map file
   * instead of every cell's shape, and replayed when loading.
   */
  pieceRecipe?: { seed: number; styles: Uint8Array };
  /**
   * Lays out one chunk's pieces on first access (REQ-029, REQ-037), so a
   * large map does not tile every chunk when it loads. Pieces never cross
   * chunk borders, which keeps the lazy layout independent of order.
   */
  tiler?: (world: VoxelWorld, cx: number, cz: number) => void;
  /**
   * Surroundings outside the voxel grid (REQ-038): first air layer of the
   * Duplo cell at column (x, z), or null where nothing is loaded (solid).
   */
  outside?: (x: number, z: number) => number | null;
  /** Whether the surroundings cell at column (x, z) is water (REQ-039). */
  outsideWater?: (x: number, z: number) => boolean;
}

function emptyChunk(): Chunk {
  return {
    base: 0,
    layers: 0,
    fill: AIR,
    data: new Uint8Array(0),
    shape: new Uint8Array(0),
    tiled: false,
  };
}

export function createWorld(
  sizeX: number,
  sizeZ: number,
  height: number,
  groundTop: number,
): VoxelWorld {
  const chunksX = Math.ceil(sizeX / CHUNK_SIZE);
  const chunksZ = Math.ceil(sizeZ / CHUNK_SIZE);
  const chunks: Chunk[] = [];
  for (let i = 0; i < chunksX * chunksZ; i++) chunks.push(emptyChunk());
  return { sizeX, sizeZ, height, groundTop, chunks, chunksX, chunksZ };
}

export function inBounds(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
): boolean {
  const gx = x + world.sizeX / 2;
  const gz = z + world.sizeZ / 2;
  return (
    gx >= 0 &&
    gx < world.sizeX &&
    gz >= 0 &&
    gz < world.sizeZ &&
    y >= 0 &&
    y < world.height
  );
}

/** The chunk at chunk coordinates, or undefined outside the map. */
export function chunkAt(world: VoxelWorld, cx: number, cz: number): Chunk | undefined {
  if (cx < 0 || cz < 0 || cx >= world.chunksX || cz >= world.chunksZ) return undefined;
  return world.chunks[cz * world.chunksX + cx];
}

/** Chunk holding a column, and the column's index inside the chunk. */
function locate(
  world: VoxelWorld,
  x: number,
  z: number,
  tile = false,
): { chunk: Chunk; column: number } {
  const gx = x + world.sizeX / 2;
  const gz = z + world.sizeZ / 2;
  const cx = Math.floor(gx / CHUNK_SIZE);
  const cz = Math.floor(gz / CHUNK_SIZE);
  const chunk = world.chunks[cz * world.chunksX + cx]!;
  if (tile && !chunk.tiled && world.tiler) {
    // Lay out the untouched chunk before its pieces are read or changed.
    chunk.tiled = true;
    world.tiler(world, cx, cz);
  }
  return { chunk, column: (gz - cz * CHUNK_SIZE) * CHUNK_SIZE + (gx - cx * CHUNK_SIZE) };
}

/** Lay out the pieces of every chunk now (tests and tools). */
export function tileAll(world: VoxelWorld): void {
  if (!world.tiler) return;
  for (let cz = 0; cz < world.chunksZ; cz++) {
    for (let cx = 0; cx < world.chunksX; cx++) {
      const chunk = world.chunks[cz * world.chunksX + cx]!;
      if (chunk.tiled) continue;
      chunk.tiled = true;
      world.tiler(world, cx, cz);
    }
  }
}

/**
 * Make a chunk store layers [lo, hi). New layers below the old window take
 * the fill block; new layers above are air. Never shrinks.
 */
export function reserveLayers(chunk: Chunk, lo: number, hi: number): void {
  const oldLo = chunk.base;
  const oldHi = chunk.base + chunk.layers;
  if (chunk.layers > 0 && lo >= oldLo && hi <= oldHi) return;
  const newLo = chunk.layers > 0 ? Math.min(lo, oldLo) : lo;
  const newHi = chunk.layers > 0 ? Math.max(hi, oldHi) : hi;
  const layers = newHi - newLo;
  const data = new Uint8Array(layers * AREA);
  const shape = new Uint8Array(layers * AREA);
  // Layers below the old window were implicit fill blocks.
  const fillTop = chunk.layers > 0 ? oldLo : Math.max(newLo, Math.min(newHi, oldLo));
  if (chunk.fill !== AIR) data.fill(chunk.fill, 0, Math.max(0, fillTop - newLo) * AREA);
  if (chunk.layers > 0) {
    const offset = (oldLo - newLo) * AREA;
    data.set(chunk.data, offset);
    shape.set(chunk.shape, offset);
  }
  chunk.base = newLo;
  chunk.layers = layers;
  chunk.data = data;
  chunk.shape = shape;
}

/** Block id at integer block coordinates; air outside the grid. */
export function getBlock(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
): number {
  if (!inBounds(world, x, y, z)) return AIR;
  const { chunk, column } = locate(world, x, z);
  if (y < chunk.base) return chunk.fill;
  const layer = y - chunk.base;
  if (layer >= chunk.layers) return AIR;
  return chunk.data[layer * AREA + column] ?? AIR;
}

export function setBlock(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
  id: number,
): void {
  if (!inBounds(world, x, y, z)) return;
  const { chunk, column } = locate(world, x, z, true);
  const top = chunk.base + chunk.layers;
  if (y < chunk.base || y >= top) {
    // Outside the window the value is implicit: fill below, air above.
    const implicit = y < chunk.base ? chunk.fill : AIR;
    if (id === implicit) return;
    if (chunk.layers === 0) {
      reserveLayers(chunk, y, Math.min(world.height, y + 1 + GROW_SLACK));
    } else if (y < chunk.base) {
      reserveLayers(chunk, Math.max(0, y - GROW_SLACK), top);
    } else {
      reserveLayers(chunk, chunk.base, Math.min(world.height, y + 1 + GROW_SLACK));
    }
  }
  chunk.data[(y - chunk.base) * AREA + column] = id;
}

/** Packed piece footprint at a cell; 0 (1x1) outside the stored window. */
export function getShape(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
): number {
  if (!inBounds(world, x, y, z)) return 0;
  const { chunk, column } = locate(world, x, z, true);
  const layer = y - chunk.base;
  if (layer < 0 || layer >= chunk.layers) return 0;
  return chunk.shape[layer * AREA + column] ?? 0;
}

export function setShape(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
  shape: number,
): void {
  if (!inBounds(world, x, y, z)) return;
  const { chunk, column } = locate(world, x, z, true);
  const layer = y - chunk.base;
  if (layer < 0 || layer >= chunk.layers) {
    if (shape === 0) return;
    reserveLayers(chunk, Math.min(y, chunk.layers ? chunk.base : y), Math.max(y + 1, chunk.base + chunk.layers));
  }
  chunk.shape[(y - chunk.base) * AREA + column] = shape;
}

/**
 * Layer range [lo, hi) that can contain visible faces of a chunk: from
 * the lowest base among the chunk (minus one, for the top of its fill)
 * and its four neighbours (their air can expose this chunk's fill) up to
 * the top of the chunk's solid part.
 */
export function chunkLayerRange(
  world: VoxelWorld,
  cx: number,
  cz: number,
): [number, number] {
  const chunk = chunkAt(world, cx, cz);
  if (!chunk) return [0, 0];
  const hasFill = chunk.fill !== AIR && chunk.base > 0;
  if (chunk.layers === 0 && !hasFill) return [0, 0];
  let lo = chunk.base - 1;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const n = chunkAt(world, cx + dx, cz + dz);
    if (n) lo = Math.min(lo, n.base);
  }
  const hi = chunk.base + chunk.layers;
  return [Math.max(0, lo), Math.min(world.height, hi)];
}

/** Bytes used by stored layers (block ids and shapes), for diagnostics. */
export function storedBytes(world: VoxelWorld): number {
  let total = 0;
  for (const c of world.chunks) total += c.data.length + c.shape.length;
  return total;
}
