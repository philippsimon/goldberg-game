/**
 * Surroundings of a real area in Duplo-size bricks (REQ-038). Outside the
 * toy-brick area of REQ-036 the map is a height field of cells 2 x 2 studs
 * wide and two bricks (six plates) per step: terrain, forest canopy and
 * solid buildings. It is generated at build time into square tiles that
 * the game loads near the player, plus a coarse overview for the far
 * view. Pure so it can be unit-tested.
 */

import {
  type AreaFeature,
  forEachInRings,
  KIND_BLOCK,
  KIND_ORDER,
  strokeSegment,
} from './area.ts';
import { AIR, BLOCK_IDS } from './blocks.ts';
import { METERS_PER_STUD, PLATES_PER_BRICK } from './scale.ts';

/** Studs per Duplo cell edge. */
export const DUPLO_STUDS = 2;
/** Plates per Duplo brick: two toy bricks. */
export const DUPLO_PLATES = 2 * PLATES_PER_BRICK;
/** Cells per tile edge (a tile is 512 studs, about 187 m). */
export const TILE_CELLS = 256;
export const TILE_STUDS = TILE_CELLS * DUPLO_STUDS;
/** Cells per overview block edge (32 studs). */
export const OVERVIEW_CELLS = 16;
export const OVERVIEW_STUDS = OVERVIEW_CELLS * DUPLO_STUDS;

/** A building part reduced to what the Duplo area needs, metres. */
export interface SurroundingsBuilding {
  /** Ground height above sea level. */
  g: number;
  /** Height of the block above the ground. */
  h: number;
  /** Ground outline rings [east, north] around the centre. */
  r: Array<Array<[number, number]>>;
}

/** Terrain heights on a square grid around the centre. */
export interface HeightGrid {
  samples: number;
  /** Metres between samples. */
  step: number;
  /** Row by row from the south-west, metres above sea level. */
  heights: Float32Array;
}

export interface SurroundingsSource {
  /** Half the side of the whole map, studs (a multiple of 32). */
  halfStuds: number;
  /** Half the side of the toy-brick area in the middle, studs. */
  innerHalfStuds: number;
  grid: HeightGrid;
  features: AreaFeature[];
  buildings: SurroundingsBuilding[];
  /** Plate layer of the first air above a terrain height (shared datum). */
  toPlates: (heightM: number) => number;
}

/** Cells of one tile: ground and top in plates, block on top. */
export interface SurroundingsTile {
  ground: Int16Array;
  top: Int16Array;
  /** Block on top; AIR marks cells inside the toy-brick area. */
  topId: Uint8Array;
}

/** Tiles per side of the map. */
export function tilesPerSide(halfStuds: number): number {
  return Math.ceil((2 * halfStuds) / TILE_STUDS);
}

// --- Height grid file "GAH2": u16 samples, f32 step, f32 minimum, then
// per row the first value and differences, in decimetres as i16. ---

export function encodeHeightGrid(grid: HeightGrid): Uint8Array {
  let min = Infinity;
  for (const h of grid.heights) min = Math.min(min, h);
  const n = grid.samples;
  const bytes = new Uint8Array(14 + n * n * 2);
  const view = new DataView(bytes.buffer);
  bytes.set([71, 65, 72, 50]); // GAH2
  view.setUint16(4, n, true);
  view.setFloat32(6, grid.step, true);
  view.setFloat32(10, min, true);
  for (let j = 0; j < n; j++) {
    let prev = 0;
    for (let i = 0; i < n; i++) {
      const dm = Math.round((grid.heights[j * n + i]! - min) * 10);
      view.setInt16(14 + (j * n + i) * 2, dm - prev, true);
      prev = dm;
    }
  }
  return bytes;
}

export function decodeHeightGrid(bytes: Uint8Array): HeightGrid {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'GAH2') {
    throw new Error('bad height grid file');
  }
  const n = view.getUint16(4, true);
  const step = view.getFloat32(6, true);
  const min = view.getFloat32(10, true);
  if (bytes.length !== 14 + n * n * 2) throw new Error('height grid size mismatch');
  const heights = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    let dm = 0;
    for (let i = 0; i < n; i++) {
      dm += view.getInt16(14 + (j * n + i) * 2, true);
      heights[j * n + i] = min + dm / 10;
    }
  }
  return { samples: n, step, heights };
}

/** Bilinear height at a point in metres from the centre. */
export function gridHeight(grid: HeightGrid, east: number, north: number): number {
  const n = grid.samples;
  const half = ((n - 1) * grid.step) / 2;
  const fx = Math.max(0, Math.min(n - 1.0001, (east + half) / grid.step));
  const fz = Math.max(0, Math.min(n - 1.0001, (north + half) / grid.step));
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const u = fx - i;
  const v = fz - j;
  const h = (a: number, b: number) => grid.heights[b * n + a]!;
  return (
    h(i, j) * (1 - u) * (1 - v) +
    h(i + 1, j) * u * (1 - v) +
    h(i, j + 1) * (1 - u) * v +
    h(i + 1, j + 1) * u * v
  );
}

/** Lowest terrain height of a grid. */
export function gridMinimum(grid: HeightGrid): number {
  let min = Infinity;
  for (const h of grid.heights) min = Math.min(min, h);
  return min;
}

/** Round plates to whole Duplo bricks. */
export function toDuplo(plates: number): number {
  return Math.round(plates / DUPLO_PLATES) * DUPLO_PLATES;
}

/** Deterministic hash of a cell to [0, 1). */
function hash01(x: number, z: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Forest canopy: tree heights in Duplo bricks, with a few clearings. */
function canopy(cx: number, cz: number): number {
  if (hash01(cx, cz, 1) < 0.12) return 0;
  const cluster = hash01(Math.floor(cx / 3), Math.floor(cz / 3), 2);
  return 12 + Math.floor(cluster * 9);
}

interface Bounds {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

function boundsOf(points: Iterable<[number, number]>, pad = 0): Bounds {
  const b = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const [x, z] of points) {
    b.x0 = Math.min(b.x0, x - pad);
    b.x1 = Math.max(b.x1, x + pad);
    b.z0 = Math.min(b.z0, z - pad);
    b.z1 = Math.max(b.z1, z + pad);
  }
  return b;
}

/**
 * Index of features and buildings per tile, so each tile only rasterises
 * what touches it.
 */
export interface TileIndex {
  features: Map<string, AreaFeature[]>;
  buildings: Map<string, SurroundingsBuilding[]>;
}

export function indexSources(src: SurroundingsSource): TileIndex {
  const n = tilesPerSide(src.halfStuds);
  const tileOf = (m: number) => (m / METERS_PER_STUD + src.halfStuds) / TILE_STUDS;
  const add = <T>(map: Map<string, T[]>, b: Bounds, item: T) => {
    const i0 = Math.max(0, Math.floor(tileOf(b.x0)));
    const i1 = Math.min(n - 1, Math.floor(tileOf(b.x1)));
    const j0 = Math.max(0, Math.floor(tileOf(b.z0)));
    const j1 = Math.min(n - 1, Math.floor(tileOf(b.z1)));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const key = `${i},${j}`;
        const list = map.get(key);
        if (list) list.push(item);
        else map.set(key, [item]);
      }
    }
  };
  const index: TileIndex = { features: new Map(), buildings: new Map() };
  const sorted = [...src.features].sort(
    (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind),
  );
  for (const f of sorted) {
    const pts = f.rings ? f.rings.flat() : (f.line ?? []);
    if (pts.length === 0) continue;
    add(index.features, boundsOf(pts, (f.width ?? 0) / 2), f);
  }
  for (const b of src.buildings) add(index.buildings, boundsOf(b.r.flat()), b);
  return index;
}

/** Generate the cells of tile (i, j). */
export function generateTile(
  src: SurroundingsSource,
  index: TileIndex,
  i: number,
  j: number,
): SurroundingsTile {
  const n = TILE_CELLS;
  const tile: SurroundingsTile = {
    ground: new Int16Array(n * n),
    top: new Int16Array(n * n),
    topId: new Uint8Array(n * n),
  };
  const key = `${i},${j}`;
  // Metres to tile-local cell coordinates (cell centres at integer + 0.5).
  const cellX = (m: number) => (m / METERS_PER_STUD + src.halfStuds - i * TILE_STUDS) / DUPLO_STUDS;
  const cellZ = (m: number) => (m / METERS_PER_STUD + src.halfStuds - j * TILE_STUDS) / DUPLO_STUDS;
  // Surfaces, in draw order.
  const surface = new Uint8Array(n * n).fill(BLOCK_IDS.grass);
  for (const f of index.features.get(key) ?? []) {
    const id = BLOCK_IDS[KIND_BLOCK[f.kind]];
    if (f.rings) {
      forEachInRings(n, f.rings.map((r) => r.map(([x, z]) => [cellX(x), cellZ(z)])), (c) => {
        surface[c] = id;
      });
    }
    if (f.line && f.width) {
      const pts = f.line.map(([x, z]) => [cellX(x), cellZ(z)] as [number, number]);
      // At least one cell wide, so small paths stay connected.
      const r = Math.max(0.75, f.width / METERS_PER_STUD / DUPLO_STUDS / 2);
      for (let k = 0; k + 1 < pts.length; k++) strokeSegment(surface, n, pts[k]!, pts[k + 1]!, r, id);
    }
  }
  // Terrain, and cells inside the toy-brick area.
  const inner = src.innerHalfStuds;
  for (let cz = 0; cz < n; cz++) {
    for (let cx = 0; cx < n; cx++) {
      const c = cz * n + cx;
      const sx = i * TILE_STUDS + cx * DUPLO_STUDS - src.halfStuds;
      const sz = j * TILE_STUDS + cz * DUPLO_STUDS - src.halfStuds;
      if (sx >= -inner && sx < inner && sz >= -inner && sz < inner) continue;
      if (sx >= src.halfStuds || sz >= src.halfStuds) continue;
      const east = (sx + DUPLO_STUDS / 2) * METERS_PER_STUD;
      const north = (sz + DUPLO_STUDS / 2) * METERS_PER_STUD;
      const ground = toDuplo(src.toPlates(gridHeight(src.grid, east, north)));
      tile.ground[c] = ground;
      tile.top[c] = ground;
      tile.topId[c] = surface[c]!;
      if (surface[c] === BLOCK_IDS.leaves) {
        const trees = canopy(i * n + cx, j * n + cz);
        tile.top[c] = ground + trees * DUPLO_PLATES;
      }
    }
  }
  // Buildings: solid blocks with a roof on top.
  for (const b of index.buildings.get(key) ?? []) {
    const roof = toDuplo(src.toPlates(b.g + b.h));
    forEachInRings(n, b.r.map((r) => r.map(([x, z]) => [cellX(x), cellZ(z)])), (c) => {
      if (tile.topId[c] === AIR) return;
      const top = Math.max(roof, tile.ground[c]! + DUPLO_PLATES);
      if (tile.topId[c] === BLOCK_IDS.roof && tile.top[c]! >= top) return;
      tile.top[c] = top;
      tile.topId[c] = BLOCK_IDS.roof;
    });
  }
  return tile;
}

/** Block a coarse box side shows below a top block. */
export function sideBlockOf(topId: number): number {
  if (topId === BLOCK_IDS.roof) return BLOCK_IDS.wall;
  if (topId === BLOCK_IDS.leaves) return BLOCK_IDS.leaves;
  return BLOCK_IDS.dirt;
}

// --- Tile file "GST1": u16 cells per side, then ground in Duplo bricks
// as per-row differences (i16), block height above ground in Duplo
// bricks (u8), and the top block (u8). Gzip-compressed on disk. ---

export function encodeTile(tile: SurroundingsTile): Uint8Array {
  const n = TILE_CELLS;
  const cells = n * n;
  const bytes = new Uint8Array(6 + cells * 4);
  const view = new DataView(bytes.buffer);
  bytes.set([71, 83, 84, 49]); // GST1
  view.setUint16(4, n, true);
  for (let z = 0; z < n; z++) {
    let prev = 0;
    for (let x = 0; x < n; x++) {
      const c = z * n + x;
      const g = tile.ground[c]! / DUPLO_PLATES;
      view.setInt16(6 + c * 2, g - prev, true);
      prev = g;
      bytes[6 + cells * 2 + c] = (tile.top[c]! - tile.ground[c]!) / DUPLO_PLATES;
      bytes[6 + cells * 3 + c] = tile.topId[c]!;
    }
  }
  return bytes;
}

export function decodeTile(bytes: Uint8Array): SurroundingsTile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'GST1') throw new Error('bad tile file');
  const n = view.getUint16(4, true);
  if (n !== TILE_CELLS || bytes.length !== 6 + n * n * 4) throw new Error('tile size mismatch');
  const cells = n * n;
  const tile: SurroundingsTile = {
    ground: new Int16Array(cells),
    top: new Int16Array(cells),
    topId: bytes.slice(6 + cells * 3, 6 + cells * 4),
  };
  for (let z = 0; z < n; z++) {
    let g = 0;
    for (let x = 0; x < n; x++) {
      const c = z * n + x;
      g += view.getInt16(6 + c * 2, true);
      tile.ground[c] = g * DUPLO_PLATES;
      tile.top[c] = (g + bytes[6 + cells * 2 + c]!) * DUPLO_PLATES;
    }
  }
  return tile;
}

/** Coarse summary of overview blocks (32 studs) for the far view. */
export interface Overview {
  /** Blocks per side. */
  size: number;
  max: Int16Array;
  min: Int16Array;
  topId: Uint8Array;
}

export function createOverview(halfStuds: number): Overview {
  const size = Math.ceil((2 * halfStuds) / OVERVIEW_STUDS);
  return {
    size,
    max: new Int16Array(size * size),
    min: new Int16Array(size * size),
    topId: new Uint8Array(size * size),
  };
}

/** Add tile (i, j) to the overview: highest top, lowest ground, top block. */
export function addToOverview(ov: Overview, tile: SurroundingsTile, i: number, j: number): void {
  const per = TILE_CELLS / OVERVIEW_CELLS;
  for (let bz = 0; bz < per; bz++) {
    for (let bx = 0; bx < per; bx++) {
      const ox = i * per + bx;
      const oz = j * per + bz;
      if (ox >= ov.size || oz >= ov.size) continue;
      let max = -Infinity;
      let min = Infinity;
      const counts = new Map<number, number>();
      for (let z = 0; z < OVERVIEW_CELLS; z++) {
        for (let x = 0; x < OVERVIEW_CELLS; x++) {
          const c = (bz * OVERVIEW_CELLS + z) * TILE_CELLS + bx * OVERVIEW_CELLS + x;
          if (tile.topId[c] === AIR) continue;
          max = Math.max(max, tile.top[c]!);
          min = Math.min(min, tile.ground[c]!);
        }
      }
      if (max === -Infinity) continue;
      // Top block: the most common among cells near the highest top.
      for (let z = 0; z < OVERVIEW_CELLS; z++) {
        for (let x = 0; x < OVERVIEW_CELLS; x++) {
          const c = (bz * OVERVIEW_CELLS + z) * TILE_CELLS + bx * OVERVIEW_CELLS + x;
          const id = tile.topId[c]!;
          if (id === AIR || tile.top[c]! < max - DUPLO_PLATES) continue;
          counts.set(id, (counts.get(id) ?? 0) + 1);
        }
      }
      let topId = AIR;
      let best = 0;
      for (const [id, k] of counts) {
        if (k > best) {
          best = k;
          topId = id;
        }
      }
      const o = oz * ov.size + ox;
      ov.max[o] = max;
      ov.min[o] = min;
      ov.topId[o] = topId;
    }
  }
}

// --- Overview file "GSO1": u16 blocks per side, then max and min plates
// (i16) and the top block (u8). ---

export function encodeOverview(ov: Overview): Uint8Array {
  const cells = ov.size * ov.size;
  const bytes = new Uint8Array(6 + cells * 5);
  const view = new DataView(bytes.buffer);
  bytes.set([71, 83, 79, 49]); // GSO1
  view.setUint16(4, ov.size, true);
  for (let c = 0; c < cells; c++) {
    view.setInt16(6 + c * 2, ov.max[c]!, true);
    view.setInt16(6 + cells * 2 + c * 2, ov.min[c]!, true);
  }
  bytes.set(ov.topId, 6 + cells * 4);
  return bytes;
}

export function decodeOverview(bytes: Uint8Array): Overview {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'GSO1') {
    throw new Error('bad overview file');
  }
  const size = view.getUint16(4, true);
  const cells = size * size;
  if (bytes.length !== 6 + cells * 5) throw new Error('overview size mismatch');
  const ov: Overview = {
    size,
    max: new Int16Array(cells),
    min: new Int16Array(cells),
    topId: bytes.slice(6 + cells * 4),
  };
  for (let c = 0; c < cells; c++) {
    ov.max[c] = view.getInt16(6 + c * 2, true);
    ov.min[c] = view.getInt16(6 + cells * 2 + c * 2, true);
  }
  return ov;
}

/** Contents of the surroundings meta file the game loads first. */
export interface SurroundingsMeta {
  halfStuds: number;
  innerHalfStuds: number;
  tilesPerSide: number;
  /** Tiles that hold cells (others are inside the toy-brick area). */
  tiles: string[];
  /** Hash of the sources and generator, to skip unchanged rebuilds. */
  hash: string;
}
