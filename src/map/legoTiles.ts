/**
 * The toy-brick map in tiles (REQ-047): a meta file with the map size,
 * piece recipe and toy-brick region, plus one gzip file per square of
 * TILE_CHUNKS x TILE_CHUNKS chunks. The game loads the tiles around the
 * player and drops untouched ones far away, so the toy-brick region can
 * be much larger than what fits in memory at once.
 *
 * Tile layout, little-endian: magic "GMT1", then one window record per
 * toy-brick chunk of the tile in x-major rows (u16 base, u16 layers,
 * u8 fill block), then the stored layers of those chunks, in the same
 * order, as run-length encoded block ids: (u16 runLength, u8 id)*.
 * Piece shapes are not stored: they are replayed from the recipe.
 */

import { CHUNK_SIZE, createWorld, isLegoChunk, newChunk, type TowerPlace, type VoxelWorld } from './model.ts';
import { applyPieceRecipe } from './pieces.ts';
import { PLATES_PER_BRICK } from './scale.ts';
import { frameStats } from '../render/frameStats.ts';

const MAGIC = 'GMT1';
const WINDOW_BYTES = 5;
const MAX_RUN = 0xffff;

/** Chunks per tile edge (256 studs). */
export const TILE_CHUNKS = 16;
/** Studs per tile edge. */
export const TILE_SPAN = TILE_CHUNKS * CHUNK_SIZE;

/** Contents of a tiled map's lego.json. */
export interface LegoMeta {
  format: 1;
  sizeX: number;
  sizeZ: number;
  height: number;
  groundTop: number;
  seed: number;
  /** Piece style code per block id. */
  styles: number[];
  /** Toy-brick region: alternating run lengths of 0 and 1 chunks. */
  mask: number[];
  /** Tiles with toy-brick chunks, as "i_j". */
  tiles: string[];
  /** Hash of the sources, to skip unchanged rebuilds. */
  hash?: string;
  /** The water tower, drawn as a model from afar (REQ-079). */
  waterTower?: TowerPlace;
}

/** Run lengths of a 0/1 mask, starting with a (possibly empty) 0 run. */
export function maskRuns(mask: Uint8Array): number[] {
  const runs: number[] = [];
  let value = 0;
  let length = 0;
  for (const m of mask) {
    if (m === value) {
      length++;
      continue;
    }
    runs.push(length);
    value = m;
    length = 1;
  }
  runs.push(length);
  return runs;
}

/** The mask of `size` chunks that `maskRuns` describes. */
export function maskFromRuns(runs: number[], size: number): Uint8Array {
  const mask = new Uint8Array(size);
  let at = 0;
  runs.forEach((length, i) => {
    if (at + length > size) throw new Error('lego mask too long');
    if (i % 2 === 1) mask.fill(1, at, at + length);
    at += length;
  });
  if (at !== size) throw new Error('lego mask too short');
  return mask;
}

/** Toy-brick chunks of tile (ti, tj), in x-major rows. */
function tileChunks(world: VoxelWorld, ti: number, tj: number): Array<[number, number]> {
  const list: Array<[number, number]> = [];
  for (let cz = tj * TILE_CHUNKS; cz < Math.min(world.chunksZ, (tj + 1) * TILE_CHUNKS); cz++) {
    for (let cx = ti * TILE_CHUNKS; cx < Math.min(world.chunksX, (ti + 1) * TILE_CHUNKS); cx++) {
      if (isLegoChunk(world, cx, cz)) list.push([cx, cz]);
    }
  }
  return list;
}

/** Tiles that hold toy-brick chunks, as [i, j]. */
export function legoTilesOf(world: VoxelWorld): Array<[number, number]> {
  const tiles: Array<[number, number]> = [];
  for (let tj = 0; tj * TILE_CHUNKS < world.chunksZ; tj++) {
    for (let ti = 0; ti * TILE_CHUNKS < world.chunksX; ti++) {
      if (tileChunks(world, ti, tj).length > 0) tiles.push([ti, tj]);
    }
  }
  return tiles;
}

/** Meta file contents for a compiled world. */
export function legoMetaOf(world: VoxelWorld): LegoMeta {
  const mask = world.lego ?? new Uint8Array(world.chunksX * world.chunksZ).fill(1);
  return {
    format: 1,
    sizeX: world.sizeX,
    sizeZ: world.sizeZ,
    height: world.height,
    groundTop: world.groundTop,
    seed: world.pieceRecipe?.seed ?? 0,
    styles: [...(world.pieceRecipe?.styles ?? [])],
    mask: maskRuns(mask),
    tiles: legoTilesOf(world).map(([i, j]) => `${i}_${j}`),
    ...(world.waterTower ? { waterTower: world.waterTower } : {}),
  };
}

/** An empty world for a meta file: tiles fill its chunks when loaded. */
export function worldFromMeta(meta: LegoMeta): VoxelWorld {
  if (meta.format !== 1) throw new Error(`unknown lego map format ${String(meta.format)}`);
  const chunksX = Math.ceil(meta.sizeX / CHUNK_SIZE);
  const chunksZ = Math.ceil(meta.sizeZ / CHUNK_SIZE);
  const mask = maskFromRuns(meta.mask, chunksX * chunksZ);
  const world = createWorld(meta.sizeX, meta.sizeZ, meta.height, meta.groundTop, mask);
  world.chunks.fill(undefined);
  if (meta.waterTower) world.waterTower = meta.waterTower;
  if (meta.styles.length > 0) {
    world.pieceRecipe = { seed: meta.seed, styles: Uint8Array.from(meta.styles) };
    applyPieceRecipe(world, PLATES_PER_BRICK);
  }
  return world;
}

/** Encode tile (ti, tj) of a fully held world (uncompressed). */
export function encodeTile(world: VoxelWorld, ti: number, tj: number): Uint8Array {
  const list = tileChunks(world, ti, tj);
  const chunks = list.map(([cx, cz]) => {
    const chunk = world.chunks[cz * world.chunksX + cx];
    if (!chunk) throw new Error(`chunk ${cx},${cz} not held`);
    return chunk;
  });
  let runs = new Uint8Array(1 << 16);
  let used = 0;
  const push = (length: number, id: number) => {
    if (used + 3 > runs.length) {
      const bigger = new Uint8Array(runs.length * 2);
      bigger.set(runs);
      runs = bigger;
    }
    runs[used] = length & 0xff;
    runs[used + 1] = length >> 8;
    runs[used + 2] = id;
    used += 3;
  };
  let value = -1;
  let length = 0;
  for (const chunk of chunks) {
    for (const id of chunk.data) {
      if (id === value && length < MAX_RUN) {
        length++;
        continue;
      }
      if (length > 0) push(length, value);
      value = id;
      length = 1;
    }
  }
  if (length > 0) push(length, value);
  const head = 4 + chunks.length * WINDOW_BYTES;
  const bytes = new Uint8Array(head + used);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < 4; i++) bytes[i] = MAGIC.charCodeAt(i);
  chunks.forEach((chunk, n) => {
    const at = 4 + n * WINDOW_BYTES;
    view.setUint16(at, chunk.base, true);
    view.setUint16(at + 2, chunk.layers, true);
    view.setUint8(at + 4, chunk.fill);
  });
  bytes.set(runs.subarray(0, used), head);
  return bytes;
}

/** Put a decoded tile's chunks into the world; returns their coordinates. */
export function decodeTile(
  world: VoxelWorld,
  ti: number,
  tj: number,
  bytes: Uint8Array,
): Array<[number, number]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== MAGIC) throw new Error('bad tile magic');
  const list = tileChunks(world, ti, tj);
  let offset = 4 + list.length * WINDOW_BYTES;
  if (bytes.length < offset) throw new Error('tile too short');
  const chunks = list.map((_, n) => {
    const at = 4 + n * WINDOW_BYTES;
    const chunk = newChunk();
    chunk.base = view.getUint16(at, true);
    chunk.layers = view.getUint16(at + 2, true);
    chunk.fill = view.getUint8(at + 4);
    if (chunk.base + chunk.layers > world.height) throw new Error('tile window too high');
    chunk.data = new Uint8Array(chunk.layers * CHUNK_SIZE * CHUNK_SIZE);
    chunk.shape = new Uint16Array(chunk.data.length);
    return chunk;
  });
  const total = chunks.reduce((sum, c) => sum + c.data.length, 0);
  let n = 0;
  let cell = 0;
  let filled = 0;
  for (; offset + 3 <= bytes.length; offset += 3) {
    let length = view.getUint16(offset, true);
    const id = view.getUint8(offset + 2);
    if (filled + length > total) throw new Error('tile data overflow');
    filled += length;
    while (length > 0) {
      while (chunks[n]!.data.length === cell) {
        n++;
        cell = 0;
      }
      const chunk = chunks[n]!;
      const take = Math.min(length, chunk.data.length - cell);
      chunk.data.fill(id, cell, cell + take);
      cell += take;
      length -= take;
    }
  }
  if (filled !== total) throw new Error(`tile data incomplete: ${filled}/${total}`);
  list.forEach(([cx, cz], k) => {
    world.chunks[cz * world.chunksX + cx] = chunks[k]!;
  });
  return list;
}

/**
 * Loads toy-brick tiles around the player and drops untouched ones far
 * away (REQ-047). Bricks are held only close by; a wider ring keeps just
 * the column tops the renderer took from them, for the middle distance.
 * Changed chunks since the last `takeChanges` tell the renderer what to
 * rebuild: `arrived` (bricks loaded), `thinned` (bricks dropped, tops
 * kept) and `left` (tops dropped too).
 */
export class LegoTiles {
  private readonly available: Set<string>;
  private readonly loaded = new Set<string>();
  /** Tiles whose bricks were dropped while their column tops stay. */
  private readonly thin = new Set<string>();
  private readonly loading = new Map<string, Promise<void>>();
  private readonly edited = new Set<string>();
  private arrived: Array<[number, number]> = [];
  private left: Array<[number, number]> = [];
  private thinned: Array<[number, number]> = [];
  /** Tile loads that failed (they are not retried). */
  failed = 0;

  constructor(
    private readonly world: VoxelWorld,
    meta: LegoMeta,
    private readonly fetchTile: (i: number, j: number) => Promise<Uint8Array>,
    /** Never drop tiles (when nothing else could show their area). */
    private readonly keepAll: boolean,
  ) {
    this.available = new Set(meta.tiles);
  }

  get loadedTiles(): number {
    return this.loaded.size;
  }

  /** Available tiles within `radius` studs of (x, z), nearest first. */
  private tilesWithin(x: number, z: number, radius: number): Array<[number, number]> {
    const gx = x + this.world.sizeX / 2;
    const gz = z + this.world.sizeZ / 2;
    const list: Array<[number, number, number]> = [];
    for (const key of this.available) {
      const [i, j] = key.split('_').map(Number) as [number, number];
      const dx = Math.max(i * TILE_SPAN - gx, 0, gx - (i + 1) * TILE_SPAN);
      const dz = Math.max(j * TILE_SPAN - gz, 0, gz - (j + 1) * TILE_SPAN);
      const d = Math.hypot(dx, dz);
      if (d <= radius) list.push([i, j, d]);
    }
    return list.sort((a, b) => a[2] - b[2]).map(([i, j]) => [i, j]);
  }

  private load(i: number, j: number): Promise<void> {
    const key = `${i}_${j}`;
    const busy = this.loading.get(key);
    if (busy) return busy;
    const job = this.fetchTile(i, j)
      .then((bytes) => {
        // Unpacking a tile happens between frames: counted for the debug
        // display (REQ-032).
        const t0 = performance.now();
        this.arrived.push(...decodeTile(this.world, i, j, bytes));
        frameStats.add('decode', performance.now() - t0);
        this.loaded.add(key);
        this.thin.delete(key);
      })
      .catch(() => {
        // The area stays empty; the rest of the map keeps working.
        this.available.delete(key);
        this.failed++;
      })
      .finally(() => this.loading.delete(key));
    this.loading.set(key, job);
    return job;
  }

  /**
   * Start loading, a few at a time, the tiles whose bricks are wanted
   * within `radius` and those within `topsRadius` that have no tops yet.
   */
  request(x: number, z: number, radius: number, topsRadius = radius, parallel = 4): void {
    const near = new Set(this.tilesWithin(x, z, radius).map(([i, j]) => `${i}_${j}`));
    for (const [i, j] of this.tilesWithin(x, z, Math.max(radius, topsRadius))) {
      if (this.loading.size >= parallel) return;
      const key = `${i}_${j}`;
      if (this.loaded.has(key) || (this.thin.has(key) && !near.has(key))) continue;
      void this.load(i, j);
    }
  }

  /** Load every tile within `radius` and wait for them; reports progress. */
  async loadAround(
    x: number,
    z: number,
    radius: number,
    progress?: (done: number, total: number) => void,
  ): Promise<void> {
    const wanted = this.tilesWithin(x, z, radius).filter(([i, j]) => !this.loaded.has(`${i}_${j}`));
    let done = 0;
    progress?.(0, wanted.length);
    await Promise.all(
      wanted.map(([i, j]) => this.load(i, j).then(() => progress?.(++done, wanted.length))),
    );
  }

  /**
   * Drop the bricks of unchanged tiles farther than `radius` studs, and
   * their column tops too beyond `topsRadius`.
   */
  evict(x: number, z: number, radius: number, topsRadius = radius): void {
    if (this.keepAll) return;
    const near = new Set(this.tilesWithin(x, z, radius).map(([i, j]) => `${i}_${j}`));
    const wide = new Set(this.tilesWithin(x, z, Math.max(radius, topsRadius)).map(([i, j]) => `${i}_${j}`));
    for (const key of [...this.loaded, ...this.thin]) {
      if (near.has(key) || this.edited.has(key)) continue;
      const keepTops = wide.has(key);
      if (keepTops && this.thin.has(key)) continue;
      const [i, j] = key.split('_').map(Number) as [number, number];
      for (const [cx, cz] of tileChunks(this.world, i, j)) {
        this.world.chunks[cz * this.world.chunksX + cx] = undefined;
        (keepTops ? this.thinned : this.left).push([cx, cz]);
      }
      this.loaded.delete(key);
      if (keepTops) this.thin.add(key);
      else this.thin.delete(key);
    }
  }

  /** Keep the tile holding column (x, z): the player changed it. */
  markEdited(x: number, z: number): void {
    const i = Math.floor((x + this.world.sizeX / 2) / TILE_SPAN);
    const j = Math.floor((z + this.world.sizeZ / 2) / TILE_SPAN);
    this.edited.add(`${i}_${j}`);
  }

  /** Chunks loaded, thinned and dropped since the last call. */
  takeChanges(): {
    arrived: Array<[number, number]>;
    thinned: Array<[number, number]>;
    left: Array<[number, number]>;
  } {
    const changes = { arrived: this.arrived, thinned: this.thinned, left: this.left };
    this.arrived = [];
    this.thinned = [];
    this.left = [];
    return changes;
  }
}
