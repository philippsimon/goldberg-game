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
  shape: Uint16Array;
  /**
   * Duplo chunks of the surroundings (REQ-040): the minimum corner of the
   * chunk; below its window everything is 2 x 2 Duplo bricks of the fill.
   */
  duploOrigin?: readonly [number, number];
  /** Whether the world's piece tiler has laid out this chunk's pieces. */
  tiled: boolean;
}

/** Where the water tower stands (REQ-075, REQ-079). */
export interface TowerPlace {
  x: number;
  z: number;
  base: number;
  door: number;
}

export interface VoxelWorld {
  sizeX: number;
  sizeZ: number;
  height: number;
  groundTop: number;
  /**
   * Chunks in x-major rows: index cz * chunksX + cx. Undefined where the
   * world holds no toy bricks: outside the toy-brick region or not loaded
   * (REQ-047).
   */
  chunks: Array<Chunk | undefined>;
  /**
   * Toy-brick region (REQ-047): 1 per grid chunk inside it. Without it
   * every grid chunk is toy bricks. Chunks outside come from `outer`.
   */
  lego?: Uint8Array;
  chunksX: number;
  chunksZ: number;
  /**
   * How pieces were laid out (REQ-029): seed and a style code per block id
   * (index = id; 0 mixed, 1 large, 2 single). Stored in the map file
   * instead of every cell's shape, and replayed when loading.
   */
  pieceRecipe?: { seed: number; styles: Uint8Array };
  /**
   * The water tower (REQ-075): its centre cell, floor layer and door
   * angle. Distance levels leave it out and draw a model of it
   * instead (REQ-079).
   */
  waterTower?: TowerPlace;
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
  /**
   * Voxel chunks of the Duplo surroundings near the player (REQ-040), in
   * the same chunk numbering as the grid (indices outside [0, chunksX)).
   * `half` is half the side of the whole map in studs.
   */
  outer?: OuterChunks;
}

export interface OuterChunks {
  half: number;
  /** The chunk, built from the surroundings if loaded, else undefined. */
  chunk(cx: number, cz: number): Chunk | undefined;
}

/** Packed footprint of a 2 x 2 Duplo brick cell (REQ-040). */
export function duploFillShape(x: number, z: number): number {
  const dx = ((x % 4) + 4) % 4;
  const dz = ((z % 4) + 4) % 4;
  return 3 | (3 << 3) | (dx << 6) | (dz << 9) | DUPLO_BIT;
}

/** Shape flag of Duplo pieces: six plates high (REQ-040). */
export const DUPLO_BIT = 1 << 12;

function emptyChunk(): Chunk {
  return {
    base: 0,
    layers: 0,
    fill: AIR,
    data: new Uint8Array(0),
    shape: new Uint16Array(0),
    tiled: false,
  };
}

export function createWorld(
  sizeX: number,
  sizeZ: number,
  height: number,
  groundTop: number,
  /** Toy-brick region per chunk (REQ-047); chunks are made only there. */
  lego?: Uint8Array,
): VoxelWorld {
  const chunksX = Math.ceil(sizeX / CHUNK_SIZE);
  const chunksZ = Math.ceil(sizeZ / CHUNK_SIZE);
  const chunks: Array<Chunk | undefined> = new Array(chunksX * chunksZ);
  for (let i = 0; i < chunksX * chunksZ; i++) if (!lego || lego[i]) chunks[i] = emptyChunk();
  return { sizeX, sizeZ, height, groundTop, chunks, chunksX, chunksZ, ...(lego ? { lego } : {}) };
}

/** A fresh chunk with nothing stored (all air). */
export function newChunk(): Chunk {
  return emptyChunk();
}

/** Whether grid chunk (cx, cz) belongs to the toy-brick region (REQ-047). */
export function isLegoChunk(world: VoxelWorld, cx: number, cz: number): boolean {
  if (cx < 0 || cz < 0 || cx >= world.chunksX || cz >= world.chunksZ) return false;
  return !world.lego || world.lego[cz * world.chunksX + cx] === 1;
}

export function inBounds(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
): boolean {
  if (y < 0 || y >= world.height) return false;
  if (world.outer) {
    const h = world.outer.half;
    return x >= -h && x < h && z >= -h && z < h;
  }
  const gx = x + world.sizeX / 2;
  const gz = z + world.sizeZ / 2;
  return gx >= 0 && gx < world.sizeX && gz >= 0 && gz < world.sizeZ;
}

/** Half the side of everything addressable: grid plus surroundings. */
export function worldHalf(world: VoxelWorld): number {
  return world.outer ? world.outer.half : world.sizeX / 2;
}

/**
 * Whether column (x, z) lies in the toy-brick grid (not the Duplo
 * surroundings): inside the grid and its toy-brick region (REQ-047).
 */
export function inGrid(world: VoxelWorld, x: number, z: number): boolean {
  const gx = x + world.sizeX / 2;
  const gz = z + world.sizeZ / 2;
  if (!(gx >= 0 && gx < world.sizeX && gz >= 0 && gz < world.sizeZ)) return false;
  return !world.lego || isLegoChunk(world, Math.floor(gx / CHUNK_SIZE), Math.floor(gz / CHUNK_SIZE));
}

/** The toy-brick chunk at grid chunk coordinates, never a Duplo one. */
export function gridChunk(world: VoxelWorld, cx: number, cz: number): Chunk | undefined {
  if (!isLegoChunk(world, cx, cz)) return undefined;
  return world.chunks[cz * world.chunksX + cx];
}

/** The chunk at chunk coordinates, or undefined outside the map. */
export function chunkAt(world: VoxelWorld, cx: number, cz: number): Chunk | undefined {
  // Outside the grid or its toy-brick region (REQ-047): Duplo chunks.
  if (!isLegoChunk(world, cx, cz)) return world.outer?.chunk(cx, cz);
  return world.chunks[cz * world.chunksX + cx];
}

/**
 * Whether a column has a chunk: in the grid, or a loaded Duplo chunk of
 * the surroundings (REQ-040). Columns past the grid edge inside its last
 * partial chunk have none.
 */
export function hasColumn(world: VoxelWorld, x: number, z: number): boolean {
  const cx = Math.floor((x + world.sizeX / 2) / CHUNK_SIZE);
  const cz = Math.floor((z + world.sizeZ / 2) / CHUNK_SIZE);
  if (isLegoChunk(world, cx, cz)) {
    // Toy-brick chunks may still be loading (REQ-047).
    return inGrid(world, x, z) && world.chunks[cz * world.chunksX + cx] !== undefined;
  }
  return world.outer?.chunk(cx, cz) !== undefined;
}

/** Chunk holding a column, and the column's index inside the chunk. */
function locate(
  world: VoxelWorld,
  x: number,
  z: number,
  tile = false,
): { chunk: Chunk; column: number } | null {
  const gx = x + world.sizeX / 2;
  const gz = z + world.sizeZ / 2;
  const cx = Math.floor(gx / CHUNK_SIZE);
  const cz = Math.floor(gz / CHUNK_SIZE);
  const chunk = chunkAt(world, cx, cz);
  if (!chunk) return null;
  if (tile && !chunk.tiled && world.tiler) {
    // Lay out the untouched chunk before its pieces are read or changed.
    chunk.tiled = true;
    world.tiler(world, cx, cz);
  }
  return { chunk, column: (gz - cz * CHUNK_SIZE) * CHUNK_SIZE + (gx - cx * CHUNK_SIZE) };
}

/** Lay out the pieces of grid chunk (cx, cz) now unless done already. */
export function ensureTiled(world: VoxelWorld, cx: number, cz: number): void {
  const chunk = chunkAt(world, cx, cz);
  if (!chunk || chunk.tiled || !world.tiler) return;
  chunk.tiled = true;
  world.tiler(world, cx, cz);
}

/** Lay out the pieces of every chunk now (tests and tools). */
export function tileAll(world: VoxelWorld): void {
  if (!world.tiler) return;
  for (let cz = 0; cz < world.chunksZ; cz++) {
    for (let cx = 0; cx < world.chunksX; cx++) {
      const chunk = world.chunks[cz * world.chunksX + cx];
      if (!chunk || chunk.tiled) continue;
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
  const shape = new Uint16Array(layers * AREA);
  // Layers below the old window were implicit fill blocks.
  const fillTop = chunk.layers > 0 ? oldLo : Math.max(newLo, Math.min(newHi, oldLo));
  const fillLayers = Math.max(0, fillTop - newLo);
  if (chunk.fill !== AIR) data.fill(chunk.fill, 0, fillLayers * AREA);
  if (chunk.duploOrigin && chunk.fill !== AIR) {
    // Duplo fill is made of 2 x 2 Duplo bricks (REQ-040).
    const [x0, z0] = chunk.duploOrigin;
    for (let l = 0; l < fillLayers; l++) {
      for (let c = 0; c < AREA; c++) {
        shape[l * AREA + c] = duploFillShape(x0 + (c % CHUNK_SIZE), z0 + Math.floor(c / CHUNK_SIZE));
      }
    }
  }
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
  const at = locate(world, x, z);
  if (!at) return AIR;
  const { chunk, column } = at;
  if (y < chunk.base) return chunk.fill;
  const layer = y - chunk.base;
  if (layer >= chunk.layers) return AIR;
  return chunk.data[layer * AREA + column] ?? AIR;
}

/**
 * The blocks of column (x, z) by layer, looking the chunk up once:
 * faster than getBlock for many layers of one column (REQ-077).
 */
export function columnBlocks(world: VoxelWorld, x: number, z: number): (y: number) => number {
  const at = inBounds(world, x, 0, z) ? locate(world, x, z) : null;
  if (!at) return () => AIR;
  const { chunk, column } = at;
  const height = world.height;
  return (y) => {
    if (y < 0 || y >= height) return AIR;
    if (y < chunk.base) return chunk.fill;
    const layer = y - chunk.base;
    if (layer >= chunk.layers) return AIR;
    return chunk.data[layer * AREA + column] ?? AIR;
  };
}

export function setBlock(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
  id: number,
): void {
  if (!inBounds(world, x, y, z)) return;
  const at = locate(world, x, z, true);
  if (!at) return;
  const { chunk, column } = at;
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
  const at = locate(world, x, z, true);
  if (!at) return 0;
  const { chunk, column } = at;
  const layer = y - chunk.base;
  if (layer < 0 && chunk.duploOrigin && chunk.fill !== AIR) return duploFillShape(x, z);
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
  const at = locate(world, x, z, true);
  if (!at) return;
  const { chunk, column } = at;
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
  for (const c of world.chunks) if (c) total += c.data.length + c.shape.length;
  return total;
}
