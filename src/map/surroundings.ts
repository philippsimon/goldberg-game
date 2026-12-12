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
  buildingStyle,
  forEachInRings,
  isCanopy,
  KIND_BLOCK,
  KIND_ORDER,
  strokeSegment,
  vegOf,
} from './area.ts';
import { AIR, BLOCK_IDS, isSlope, SLOPE_MATERIALS } from './blocks.ts';
import { planeAt, roofPlanes, withPitch } from './roofs.ts';
import { METERS_PER_STUD, PLATES_PER_BRICK } from './scale.ts';
import { type SlopeDir, slopeId } from './slopes.ts';
import {
  duploTreeShape,
  hash01,
  type Plant,
  plantAt,
  pointsAlong,
  TREE_ROW_SPACING,
} from './vegetation.ts';

/**
 * Studs per Duplo cell edge: one cell is a 2 x 2 Duplo brick (REQ-040),
 * each Duplo stud covering 2 x 2 toy-brick studs.
 */
export const DUPLO_STUDS = 4;
/** Toy-brick studs per Duplo stud. */
export const DUPLO_STUD_PITCH = 2;
/** Plates per Duplo brick: two toy bricks. */
export const DUPLO_PLATES = 2 * PLATES_PER_BRICK;
/** Cells per tile edge (a tile is 512 studs, about 187 m). */
export const TILE_CELLS = 128;
export const TILE_STUDS = TILE_CELLS * DUPLO_STUDS;
/** Cells per overview block edge (32 studs). */
export const OVERVIEW_CELLS = 8;

/**
 * The cell a Duplo cell joins with into a 2 x 4 brick at Duplo layer
 * `layer` (REQ-040), in map cell coordinates: along x on even layers and
 * along z on odd ones, so bricks stagger like a wall. They join only when
 * both hold a brick of the same block at that layer.
 */
export function duploPartner(cx: number, cz: number, layer: number): [number, number] {
  return (layer & 1) === 0 ? [cx ^ 1, cz] : [cx, cz ^ 1];
}
export const OVERVIEW_STUDS = OVERVIEW_CELLS * DUPLO_STUDS;

/**
 * Duplo slope brick 2 x 2 x 2 (70676, docs/parts.md): one cell, two Duplo
 * bricks high, a row of Duplo studs on its uphill half and the slope on
 * its downhill half. In a tile it is the top id of a cell (any slope id;
 * its material and direction count), filling the top two layers.
 */
export const DUPLO_SLOPE_LAYERS = 2;

/**
 * Pitched roof of a building part in Duplo slope bricks (REQ-041): the
 * roof surfaces turned to the brick's pitch (two layers per cell, the
 * same rise per metre as a 45° slope brick), keeping their direction and
 * eaves. Each cell takes the course its centre lies in: course k from the
 * eaves sits 2k layers above the wall top. Nearly flat cells are plain
 * roof bricks. Returns tops (plates) and ids per cell, or null.
 */
function duploRoof(
  b: SurroundingsBuilding,
  cells: number[],
  centre: (c: number) => [number, number],
  src: SurroundingsSource,
): Map<number, { top: number; id: number }> | null {
  const planes = withPitch(roofPlanes(b.p!), 1);
  if (planes.length === 0) return null;
  const mat = Math.max(0, SLOPE_MATERIALS.indexOf(buildingStyle(b.u, b.i).slope));
  const cellM = DUPLO_STUDS * METERS_PER_STUD;
  const rise = 1.2; // metres per metre: one brick per stud
  let eaves = Infinity;
  const at = new Map<number, { h: number; dir: SlopeDir; flat: boolean }>();
  for (const c of cells) {
    const [e, n] = centre(c);
    const p = planeAt(planes, e, n);
    if (!p) continue;
    const flat = Math.hypot(p.ge, p.gn) < rise / 2;
    const dir: SlopeDir = Math.abs(p.ge) >= Math.abs(p.gn) ? (p.ge < 0 ? 0 : 1) : p.gn < 0 ? 2 : 3;
    const h = p.h0 + p.ge * e + p.gn * n;
    at.set(c, { h, dir, flat });
    if (!flat) eaves = Math.min(eaves, h - (rise * cellM) / 2);
  }
  if (!Number.isFinite(eaves)) return null;
  const wallTop = toDuplo(src.toPlates(eaves));
  const out = new Map<number, { top: number; id: number }>();
  // Real roof heights, for the check below.
  const real = roofPlanes(b.p!);
  const realH = new Map<number, number>();
  let ridge = -Infinity;
  for (const c of at.keys()) {
    const [e, n] = centre(c);
    const p = planeAt(real, e, n);
    if (!p) continue;
    const h = p.h0 + p.ge * e + p.gn * n;
    realH.set(c, h);
    ridge = Math.max(ridge, h);
  }
  for (const [c, a] of at) {
    if (a.flat) {
      out.set(c, { top: Math.max(wallTop, toDuplo(src.toPlates(a.h))), id: BLOCK_IDS.roof });
      continue;
    }
    const k = Math.max(0, Math.floor((a.h - eaves) / (rise * cellM)));
    out.set(c, {
      top: wallTop + (2 * k + DUPLO_SLOPE_LAYERS) * DUPLO_PLATES,
      id: slopeId(mat, a.dir, 1),
    });
  }
  // A roof much flatter than the brick's pitch would rise far above the
  // real ridge: then it is built of plain bricks stepping with the real
  // roof heights instead (owner request 2026-12-12).
  let top = -Infinity;
  for (const r of out.values()) top = Math.max(top, r.top);
  const realTop = Math.max(wallTop + DUPLO_PLATES, toDuplo(src.toPlates(ridge)));
  if (top - wallTop > ROOF_TOLERANCE * (realTop - wallTop)) {
    for (const [c, h] of realH) {
      out.set(c, { top: Math.max(wallTop + DUPLO_PLATES, toDuplo(src.toPlates(h))), id: BLOCK_IDS.roof });
    }
  }
  return out;
}

/**
 * How much higher than the real roof a Duplo slope roof may rise
 * (proposed): 1.6 times keeps 45° roofs, whose bricks round up a course,
 * and steps flatter roofs.
 */
export const ROOF_TOLERANCE = 1.6;

/** A building part reduced to what the Duplo area needs, metres. */
export interface SurroundingsBuilding {
  /** Ground height above sea level. */
  g: number;
  /** Height of the block above the ground. */
  h: number;
  /** Ground outline rings [east, north] around the centre. */
  r: Array<Array<[number, number]>>;
  /** Roof surfaces of a pitched roof [east, north, height] (REQ-041). */
  p?: Array<Array<[number, number, number]>>;
  /** Building use code, which picks the roof colour (REQ-041). */
  u?: string;
  /** Building id, which picks red or grey for homes (REQ-041). */
  i?: string;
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

/** Plant kinds stored in tiles (REQ-039). */
export const PLANT_KINDS = ['tree', 'conifer', 'bush'] as const;

/** A tree or bush standing on a cell of a tile (REQ-039). */
export interface TilePlant {
  cx: number;
  cz: number;
  kind: (typeof PLANT_KINDS)[number];
  variant: number;
}

/** Cells of one tile: ground and top in plates, block on top, plants. */
export interface SurroundingsTile {
  ground: Int16Array;
  top: Int16Array;
  /** Block on top; AIR marks cells inside the toy-brick area. */
  topId: Uint8Array;
  plants: TilePlant[];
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

/** Surfaces trees and bushes grow on (REQ-039). */
const PLANTABLE: ReadonlySet<number> = new Set<number>([
  BLOCK_IDS.grass,
  BLOCK_IDS.moss,
  BLOCK_IDS.soil,
]);
/** Surfaces single trees and tree rows may not stand on. */
const NO_TREE: ReadonlySet<number> = new Set<number>([
  BLOCK_IDS.street,
  BLOCK_IDS.water,
  BLOCK_IDS.rail,
  BLOCK_IDS.roof,
  AIR,
]);

/** Generate the cells and plants of tile (i, j). */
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
    plants: [],
  };
  const key = `${i},${j}`;
  // Metres to tile-local cell coordinates (cell centres at integer + 0.5).
  const cellX = (m: number) => (m / METERS_PER_STUD + src.halfStuds - i * TILE_STUDS) / DUPLO_STUDS;
  const cellZ = (m: number) => (m / METERS_PER_STUD + src.halfStuds - j * TILE_STUDS) / DUPLO_STUDS;
  // Surfaces and vegetation classes, in draw order.
  const surface = new Uint8Array(n * n).fill(BLOCK_IDS.grass);
  const veg = new Uint8Array(n * n);
  const features = index.features.get(key) ?? [];
  for (const f of features) {
    const block = KIND_BLOCK[f.kind];
    if (!block) continue;
    const id = BLOCK_IDS[block];
    const v = vegOf(f);
    if (f.rings) {
      forEachInRings(n, f.rings.map((r) => r.map(([x, z]) => [cellX(x), cellZ(z)])), (c) => {
        surface[c] = id;
        veg[c] = v;
      });
    }
    // Duplo cells are too coarse for two rails (REQ-040): a track is a
    // gravel bed with one rail strip along its middle.
    if (f.line && f.width && f.kind !== 'rail') {
      const pts = f.line.map(([x, z]) => [cellX(x), cellZ(z)] as [number, number]);
      // At least one cell wide, so small paths stay connected.
      const r = Math.max(0.6, f.width / METERS_PER_STUD / DUPLO_STUDS / 2);
      for (let k = 0; k + 1 < pts.length; k++) {
        strokeSegment(surface, n, pts[k]!, pts[k + 1]!, r, id, veg);
        if (f.kind === 'railbed') {
          strokeSegment(surface, n, pts[k]!, pts[k + 1]!, 0.5, BLOCK_IDS.rail, veg);
        }
      }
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
    }
  }
  // Buildings: solid blocks with a flat roof, or a pitched roof of Duplo
  // slope bricks following the roof surfaces (REQ-041).
  const centre = (c: number): [number, number] => [
    (i * TILE_STUDS + ((c % n) + 0.5) * DUPLO_STUDS - src.halfStuds) * METERS_PER_STUD,
    (j * TILE_STUDS + (Math.floor(c / n) + 0.5) * DUPLO_STUDS - src.halfStuds) * METERS_PER_STUD,
  ];
  for (const b of index.buildings.get(key) ?? []) {
    // Roof-only structures (REQ-052) cannot stand on posts in a height
    // field of Duplo cells: left out rather than shown as solid blocks.
    if (isCanopy({ use: b.u })) continue;
    const flat = toDuplo(src.toPlates(b.g + b.h));
    const cells: number[] = [];
    forEachInRings(n, b.r.map((r) => r.map(([x, z]) => [cellX(x), cellZ(z)])), (c) => {
      if (tile.topId[c] !== AIR) cells.push(c);
    });
    const roofs = b.p ? duploRoof(b, cells, centre, src) : null;
    for (const c of cells) {
      const r = roofs?.get(c);
      const id = r?.id ?? BLOCK_IDS.roof;
      const layers = isSlope(id) ? DUPLO_SLOPE_LAYERS : 1;
      const top = Math.max(r?.top ?? flat, tile.ground[c]! + layers * DUPLO_PLATES);
      const building = tile.topId[c] === BLOCK_IDS.roof || isSlope(tile.topId[c]!);
      if (building && tile.top[c]! >= top) continue;
      tile.top[c] = top;
      tile.topId[c] = id;
    }
  }
  // Plants (REQ-039): on a jittered grid in vegetation areas, along tree
  // rows and at mapped single trees. One plant per cell.
  const taken = new Set<number>();
  const cellM = DUPLO_STUDS * METERS_PER_STUD;
  const add = (cx: number, cz: number, plant: Plant) => {
    const c = cz * n + cx;
    if (taken.has(c)) return;
    taken.add(c);
    tile.plants.push({ cx, cz, kind: plant.kind, variant: plant.variant });
  };
  for (let cz = 0; cz < n; cz++) {
    for (let cx = 0; cx < n; cx++) {
      const c = cz * n + cx;
      if (!veg[c] || !PLANTABLE.has(tile.topId[c]!)) continue;
      const plant = plantAt(veg[c]!, i * n + cx, j * n + cz, cellM);
      if (plant) add(cx, cz, plant);
    }
  }
  for (const f of features) {
    if (f.kind !== 'tree' && f.kind !== 'treerow') continue;
    const pts = f.kind === 'tree' ? (f.line ?? []).slice(0, 1) : pointsAlong(f.line ?? [], TREE_ROW_SPACING);
    for (const [x, z] of pts) {
      const cx = Math.floor(cellX(x));
      const cz = Math.floor(cellZ(z));
      if (cx < 0 || cz < 0 || cx >= n || cz >= n) continue;
      if (NO_TREE.has(tile.topId[cz * n + cx]!)) continue;
      add(cx, cz, {
        kind: f.conifer ? 'conifer' : 'tree',
        variant: Math.floor(hash01(i * n + cx, j * n + cz, 78) * 256),
      });
    }
  }
  return tile;
}

/**
 * Heights the plants of a tile add (REQ-039), in plates: `solid` is the
 * top of trunks and bushes (they block the player), `canopy` the top of
 * tree crowns over each cell (for the far view; one walks under them).
 */
export interface PlantHeights {
  solid: Int16Array;
  solidId: Uint8Array;
  canopy: Int16Array;
}

/** Cells of a tree crown around its trunk: 3 x 3 Duplo cells. */
export const CROWN_CELLS: ReadonlyArray<readonly [number, number]> = (() => {
  const out: Array<[number, number]> = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) out.push([dx, dz]);
  return out;
})();

/** Trunk top, crown bottom and crown top of a Duplo tree, in plates. */
export function duploTreeLevels(
  plant: TilePlant,
  ground: number,
): { trunkTop: number; crownBottom: number; crownTop: number } {
  const shape = duploTreeShape(plant.variant);
  const trunkTop = ground + shape.trunk * DUPLO_PLATES;
  const crown = shape.crown + (plant.kind === 'conifer' ? 1 : 0);
  return {
    trunkTop,
    crownBottom: trunkTop - DUPLO_PLATES,
    crownTop: trunkTop - DUPLO_PLATES + crown * DUPLO_PLATES,
  };
}

export function plantHeights(tile: SurroundingsTile): PlantHeights {
  const n = TILE_CELLS;
  const h: PlantHeights = {
    solid: new Int16Array(n * n),
    solidId: new Uint8Array(n * n),
    canopy: new Int16Array(n * n),
  };
  for (const p of tile.plants) {
    const c = p.cz * n + p.cx;
    const ground = tile.top[c]!;
    if (p.kind === 'bush') {
      // One Duplo brick of leaves.
      if (tile.topId[c] === AIR) continue;
      h.solid[c] = Math.max(h.solid[c]!, ground + DUPLO_PLATES);
      h.solidId[c] = BLOCK_IDS.leaves;
      continue;
    }
    const { trunkTop, crownTop } = duploTreeLevels(p, ground);
    h.solid[c] = Math.max(h.solid[c]!, trunkTop);
    h.solidId[c] = BLOCK_IDS.wood;
    for (const [dx, dz] of CROWN_CELLS) {
      const x = p.cx + dx;
      const z = p.cz + dz;
      if (x < 0 || z < 0 || x >= n || z >= n) continue;
      const k = z * n + x;
      h.canopy[k] = Math.max(h.canopy[k]!, crownTop);
    }
  }
  return h;
}

/** Block a coarse box side shows below a top block. */
export function sideBlockOf(topId: number): number {
  // Buildings: walls under flat roofs and Duplo slope roofs (REQ-041).
  if (topId === BLOCK_IDS.roof || isSlope(topId)) return BLOCK_IDS.wall;
  if (topId === BLOCK_IDS.leaves) return BLOCK_IDS.leaves;
  if (topId === BLOCK_IDS.wood) return BLOCK_IDS.wood;
  return BLOCK_IDS.dirt;
}

// --- Tile file "GST2": u16 cells per side, then ground in Duplo bricks
// as per-row differences (i16), block height above ground in Duplo
// bricks (u8), the top block (u8), then u32 plant count and per plant
// cell x, cell z, kind and variant (u8 each). Gzip-compressed on disk. ---

export function encodeTile(tile: SurroundingsTile): Uint8Array {
  const n = TILE_CELLS;
  const cells = n * n;
  const bytes = new Uint8Array(6 + cells * 4 + 4 + tile.plants.length * 4);
  const view = new DataView(bytes.buffer);
  bytes.set([71, 83, 84, 50]); // GST2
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
  const at = 6 + cells * 4;
  view.setUint32(at, tile.plants.length, true);
  tile.plants.forEach((p, k) => {
    bytes.set([p.cx, p.cz, PLANT_KINDS.indexOf(p.kind), p.variant], at + 4 + k * 4);
  });
  return bytes;
}

export function decodeTile(bytes: Uint8Array): SurroundingsTile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'GST2') throw new Error('bad tile file');
  const n = view.getUint16(4, true);
  const cells = n * n;
  const at = 6 + cells * 4;
  if (n !== TILE_CELLS || bytes.length < at + 4) throw new Error('tile size mismatch');
  const count = view.getUint32(at, true);
  if (bytes.length !== at + 4 + count * 4) throw new Error('tile size mismatch');
  const plants: TilePlant[] = [];
  for (let k = 0; k < count; k++) {
    const o = at + 4 + k * 4;
    plants.push({
      cx: bytes[o]!,
      cz: bytes[o + 1]!,
      kind: PLANT_KINDS[bytes[o + 2]!] ?? 'tree',
      variant: bytes[o + 3]!,
    });
  }
  const tile: SurroundingsTile = {
    ground: new Int16Array(cells),
    top: new Int16Array(cells),
    topId: bytes.slice(6 + cells * 3, 6 + cells * 4),
    plants,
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
  // Tree crowns and bushes count in the far view (REQ-039).
  const plants = plantHeights(tile);
  const topOf = (c: number) =>
    Math.max(tile.top[c]!, plants.solid[c]!, plants.canopy[c]!);
  const idOf = (c: number) =>
    plants.canopy[c]! > Math.max(tile.top[c]!, plants.solid[c]!)
      ? BLOCK_IDS.leaves
      : plants.solid[c]! > tile.top[c]!
        ? plants.solidId[c]!
        : tile.topId[c]!;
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
          max = Math.max(max, topOf(c));
          min = Math.min(min, tile.ground[c]!);
        }
      }
      if (max === -Infinity) continue;
      // Top block: the most common among cells near the highest top.
      for (let z = 0; z < OVERVIEW_CELLS; z++) {
        for (let x = 0; x < OVERVIEW_CELLS; x++) {
          const c = (bz * OVERVIEW_CELLS + z) * TILE_CELLS + bx * OVERVIEW_CELLS + x;
          if (tile.topId[c] === AIR || topOf(c) < max - DUPLO_PLATES) continue;
          const id = idOf(c);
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
