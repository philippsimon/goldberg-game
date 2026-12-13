/**
 * Real-area maps (REQ-036): terrain heights on a 1 m grid plus ground
 * features in metres relative to the centre, compiled into chunk-window
 * voxels (REQ-037) at figure scale (REQ-026). Step 1 covers terrain and
 * ground surfaces only; building footprints are paved for orientation.
 */

import { BLOCK_IDS, BLOCK_NAMES, type BlockName, SLOPE_MATERIALS } from './blocks.ts';
import { GROUND_BLOCK } from './ground.ts';
import { CHUNK_SIZE, createWorld, getBlock, setBlock, type VoxelWorld } from './model.ts';
import { applyPieceRecipe, fixSlopeCells, PIECE_STYLES, type PieceStyle } from './pieces.ts';
import {
  brickTreeShape,
  hash01,
  KIND_VEG,
  type Plant,
  plantAt,
  pointsAlong,
  TREE_ROW_SPACING,
  VEG,
  VEG_CONIFER_FOREST,
} from './vegetation.ts';
import {
  buildingRun,
  type RoofColumn,
  roofColumn,
  type RoofCourses,
  roofCourses,
  roofPlanes,
  type RoofTop,
  withPitch,
} from './roofs.ts';
import { METERS_PER_BRICK, METERS_PER_STUD, PLATES_PER_BRICK } from './scale.ts';
import { slopeId, TOP_FORM } from './slopes.ts';
import { stampWaterTower } from './waterTower.ts';

export type FeatureKind =
  | 'grass'
  | 'paved'
  | 'sport'
  | 'playground'
  | 'sand'
  | 'building'
  | 'path'
  | 'street'
  | 'forest'
  | 'field'
  | 'water'
  // Vegetation (REQ-039): areas with trees or bushes, tree rows (lines)
  // and single trees (one-point lines). Rows and trees leave the ground.
  | 'park'
  | 'orchard'
  | 'scrub'
  | 'treerow'
  | 'tree'
  // More ground types (REQ-039). Rails are lines over the rail bed.
  | 'meadow'
  | 'allotments'
  | 'flowerbed'
  | 'construction'
  | 'railbed'
  | 'rail';

export interface AreaFeature {
  kind: FeatureKind;
  /** Polygon rings (outer and holes, even-odd), metres [east, north]. */
  rings?: Array<Array<[number, number]>>;
  /** Centre line of a path or street, metres [east, north]. */
  line?: Array<[number, number]>;
  /** Full width of a line feature in metres. */
  width?: number;
  /** Needle-leaved trees (forests and single trees, REQ-039). */
  conifer?: boolean;
  /** Name of a street or path from OpenStreetMap (REQ-072). */
  name?: string;
}

/**
 * One building part from the LGL LoD2 model (REQ-036): ground outline in
 * metres [east, north] around the centre, heights in metres above sea
 * level, and the LoD2 roof type code (1000 = flat).
 */
export interface AreaBuilding {
  id: string;
  ground: number;
  /** Lowest roof point (top of the walls). */
  eaves: number;
  /** Highest roof point. */
  ridge: number;
  roof: number;
  rings: Array<Array<[number, number]>>;
  /**
   * Roof surface polygons of a pitched roof (REQ-041): [east, north,
   * height] in the same metres as the outline.
   */
  roofs?: Array<Array<[number, number, number]>>;
  /** Building use, the ALKIS function code such as 31001_1010 (REQ-041). */
  use?: string;
  /** Details of the look beyond the use's colours (REQ-044). */
  look?: BuildingLook;
}

/** A building missing from the LoD2 data, from the map file (REQ-053). */
export interface ExtraBuilding {
  id: string;
  use: string;
  ring: Array<[number, number]>;
  /** Flat roof height above the lowest ground at the corners, metres. */
  height: number;
  look?: BuildingLook;
}

/**
 * Roof details of a building (REQ-044), set per building or part in the
 * map file: a flat roof where the LoD2 roof surfaces mislead (such as
 * solar panel rows modelled as a mixed roof), another flat roof block,
 * rows of solar panels or a grid of skylights, each one plate on the
 * flat roof.
 */
export interface BuildingLook {
  /** Build a flat roof at the eaves even where LoD2 has roof surfaces. */
  flat?: boolean;
  roof?: BlockName;
  solar?: boolean;
  skylights?: boolean;
  /** Wall block of the row under each window ribbon (REQ-051). */
  accent?: BlockName;
}

/**
 * Draw order: later kinds cover earlier ones, so streets lie on top of
 * parks and playgrounds on top of grass.
 */
export const KIND_ORDER: readonly FeatureKind[] = [
  'field',
  'meadow',
  'forest',
  'grass',
  'allotments',
  'flowerbed',
  'construction',
  'park',
  'orchard',
  'scrub',
  'water',
  'paved',
  'sport',
  'playground',
  'sand',
  'building',
  'path',
  'street',
  'railbed',
  'rail',
];

export const KIND_BLOCK: Partial<Record<FeatureKind, BlockName>> = {
  forest: 'moss',
  park: 'grass',
  orchard: 'grass',
  scrub: 'grass',
  meadow: 'meadow',
  allotments: 'soil',
  flowerbed: 'flowers',
  construction: 'gravel',
  railbed: 'gravel',
  rail: 'rail',
  field: 'field',
  water: 'water',
  grass: 'grass',
  paved: 'paved',
  sport: 'sport',
  playground: 'playground',
  sand: 'sand',
  building: 'paved',
  path: 'paved',
  street: 'street',
};

/** Plates under each surface (REQ-028). */
const UNDERLAY: Partial<Record<BlockName, BlockName>> = {
  grass: 'earth',
  // Sand goes at least two plates deep (owner 2026-12-13, REQ-028).
  sand: 'sand',
  street: 'gravel',
  paved: 'gravel',
  sport: 'gravel',
  playground: 'gravel',
  rail: 'gravel',
};

const STYLES: Partial<Record<BlockName, PieceStyle>> = {
  street: 'large',
  sport: 'large',
  fence: 'large',
  gravel: 'single',
  sand: 'single',
};

/** Seed of the piece layout (REQ-029). */
const AREA_PIECE_SEED = 7;

/**
 * Where the water tower stands (REQ-075): its LoD2 building id, replaced
 * by the brick tower, the shaft's centre in metres and the door's
 * direction in degrees (0 east, -90 south).
 */
export interface WaterTowerSite {
  replaces: string;
  east: number;
  north: number;
  door: number;
}

/** Fences around large sports grounds (REQ-043) with gates (REQ-088). */
export interface SportFences {
  minArea: number;
  elements: number;
  gates?: Array<[number, number]>;
  gateWidth?: number;
}

/** Width of a gate in a sports ground fence, metres (REQ-088, proposed). */
export const GATE_WIDTH = 2;

export interface AreaSource {
  name: string;
  /** Half the side of the square area, metres. */
  halfSize: number;
  /** Samples per side of the 1 m height grid (2 * halfSize + 1). */
  samples: number;
  /** Terrain heights in metres, row by row from south-west. */
  heights: Float32Array;
  features: AreaFeature[];
  /** Building parts to build (REQ-036 steps), from the LoD2 data. */
  buildings?: AreaBuilding[];
  /** Ground classes from aerial photos on the height grid (REQ-045). */
  ground?: Uint8Array;
  /** Tree points from aerial photos, metres [east, north] (REQ-045). */
  photoTrees?: Array<[number, number]>;
  /** Bush points from aerial photos, metres [east, north] (REQ-045). */
  photoBushes?: Array<[number, number]>;
  /**
   * Fences around sports grounds of at least `minArea` square metres
   * (REQ-043): `elements` lattice fence elements, two bricks each, stacked.
   * `gates`: openings (REQ-088), centre points in metres [east, north]
   * on the outline, each `gateWidth` metres wide.
   */
  sportFences?: SportFences;
  /**
   * Raised planting beds (REQ-051), metres [west, south, east, north]: a
   * wooden border one brick high around a flower bed at the same height.
   */
  beds?: Array<[number, number, number, number]>;
  /**
   * Covered walkways missing from the LoD2 data (REQ-052): an outline in
   * metres and the roof height above the lowest ground under its corners;
   * built like the cadastre's roof-only structures.
   */
  canopies?: Array<{ ring: Array<[number, number]>; height: number }>;
  /**
   * Buildings missing from the LoD2 data (REQ-053): an outline in metres,
   * the flat roof's height above the lowest ground under its corners, the
   * ALKIS use for its colours and an optional look.
   */
  extraBuildings?: ExtraBuilding[];
  /** The water tower built from bricks (REQ-075). */
  waterTower?: WaterTowerSite;
  /**
   * Toy-brick region (REQ-047): only chunks touching it are built; the
   * rest of the grid is left to the Duplo surroundings.
   */
  region?: Region;
  /** Diggable ground below the lowest point, metres. */
  depth: number;
  /** Free space above the highest point, metres. */
  headroom: number;
  /**
   * Height (metres) that plate layer `depth` stands for; defaults to the
   * lowest point. Surroundings (REQ-038) share a lower datum.
   */
  datum?: number;
}

// --- Height grid file: "GAH1", u16 samples, f32 minimum, then per row
// the first value and differences to the left neighbour, all as
// centimetres in i16 (smooth terrain compresses well with gzip). ---

export function encodeHeights(heights: Float32Array, samples: number): Uint8Array {
  let min = Infinity;
  for (const h of heights) min = Math.min(min, h);
  const bytes = new Uint8Array(10 + heights.length * 2);
  const view = new DataView(bytes.buffer);
  bytes.set([71, 65, 72, 49]); // GAH1
  view.setUint16(4, samples, true);
  view.setFloat32(6, min, true);
  for (let j = 0; j < samples; j++) {
    let prev = 0;
    for (let i = 0; i < samples; i++) {
      const cm = Math.round((heights[j * samples + i]! - min) * 100);
      view.setInt16(10 + (j * samples + i) * 2, cm - prev, true);
      prev = cm;
    }
  }
  return bytes;
}

export function decodeHeights(bytes: Uint8Array): { samples: number; heights: Float32Array } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'GAH1') {
    throw new Error('bad height grid file');
  }
  const samples = view.getUint16(4, true);
  const min = view.getFloat32(6, true);
  if (bytes.length !== 10 + samples * samples * 2) throw new Error('height grid size mismatch');
  const heights = new Float32Array(samples * samples);
  for (let j = 0; j < samples; j++) {
    let cm = 0;
    for (let i = 0; i < samples; i++) {
      cm += view.getInt16(10 + (j * samples + i) * 2, true);
      heights[j * samples + i] = min + cm / 100;
    }
  }
  return { samples, heights };
}

// --- Toy-brick region file (REQ-047): "GAR1", u16 samples, f32 step in
// metres, then one byte per sample (1 inside), rows from the south-west,
// centred on the area centre. ---

/** The toy-brick region on a square raster around the area centre. */
export interface Region {
  samples: number;
  /** Metres between samples. */
  step: number;
  cells: Uint8Array;
}

export function encodeRegion(region: Region): Uint8Array {
  const bytes = new Uint8Array(10 + region.cells.length);
  const view = new DataView(bytes.buffer);
  bytes.set([71, 65, 82, 49]); // GAR1
  view.setUint16(4, region.samples, true);
  view.setFloat32(6, region.step, true);
  bytes.set(region.cells, 10);
  return bytes;
}

export function decodeRegion(bytes: Uint8Array): Region {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'GAR1') throw new Error('bad region file');
  const samples = view.getUint16(4, true);
  const step = view.getFloat32(6, true);
  if (bytes.length !== 10 + samples * samples) throw new Error('region size mismatch');
  return { samples, step, cells: bytes.slice(10) };
}

/**
 * Chunks of a size x size stud grid (centred like the region) that touch
 * the region (REQ-047): 1 per toy-brick chunk.
 */
export function regionChunkMask(region: Region, size: number): Uint8Array {
  const chunks = size / CHUNK_SIZE;
  const mask = new Uint8Array(chunks * chunks);
  const r = (region.samples - 1) / 2;
  for (let j = 0; j < region.samples; j++) {
    for (let i = 0; i < region.samples; i++) {
      if (!region.cells[j * region.samples + i]) continue;
      // The region sample's cell, in studs from the grid corner.
      const x = (i - r) * region.step / METERS_PER_STUD + size / 2;
      const z = (j - r) * region.step / METERS_PER_STUD + size / 2;
      const d = region.step / 2 / METERS_PER_STUD;
      for (const cz of [Math.floor((z - d) / CHUNK_SIZE), Math.floor((z + d) / CHUNK_SIZE)]) {
        for (const cx of [Math.floor((x - d) / CHUNK_SIZE), Math.floor((x + d) / CHUNK_SIZE)]) {
          if (cx >= 0 && cz >= 0 && cx < chunks && cz < chunks) mask[cz * chunks + cx] = 1;
        }
      }
    }
  }
  return mask;
}

/** Grid size in studs for an area: whole chunks covering 2 * halfSize. */
export function areaGridSize(halfSize: number): number {
  return Math.ceil((2 * halfSize) / METERS_PER_STUD / CHUNK_SIZE) * CHUNK_SIZE;
}

/**
 * Surface block per column (grid order, x fastest). Columns sample at
 * their centres; x grows east and z grows north (map convention).
 */
export function rasterizeSurfaces(
  size: number,
  features: readonly AreaFeature[],
  fallback: BlockName = 'grass',
  /** Optional out: vegetation class per column (REQ-039). */
  veg?: Uint8Array,
  /**
   * Ground classes from aerial photos (REQ-045) on the 1 m grid: they
   * give the base surface, and OSM vegetation areas are left out.
   */
  ground?: { samples: number; classes: Uint8Array },
): Uint8Array {
  const out = new Uint8Array(size * size).fill(BLOCK_IDS[fallback]);
  const half = size / 2;
  if (ground) {
    const gh = (ground.samples - 1) / 2;
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        const i = Math.round((x + 0.5 - half) * METERS_PER_STUD + gh);
        const j = Math.round((z + 0.5 - half) * METERS_PER_STUD + gh);
        if (i < 0 || j < 0 || i >= ground.samples || j >= ground.samples) continue;
        const block = GROUND_BLOCK[ground.classes[j * ground.samples + i]!];
        if (block) out[z * size + x] = BLOCK_IDS[block];
      }
    }
  }
  // Metres to grid coordinates (column centres at integer + 0.5).
  const gx = (m: number) => m / METERS_PER_STUD + half;
  const sorted = [...features].sort(
    (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind),
  );
  for (const f of sorted) {
    const block = KIND_BLOCK[f.kind];
    if (!block) continue;
    if (ground && PHOTO_KINDS.has(f.kind)) continue;
    const id = BLOCK_IDS[block];
    const v = vegOf(f);
    if (f.rings) {
      forEachInRings(size, f.rings.map((r) => r.map(([x, z]) => [gx(x), gx(z)])), (c) => {
        out[c] = id;
        if (veg) veg[c] = v;
      });
    }
    if (f.line && f.width) {
      const pts = f.line.map(([x, z]) => [gx(x), gx(z)] as [number, number]);
      const r = f.width / METERS_PER_STUD / 2;
      for (let k = 0; k + 1 < pts.length; k++) {
        strokeSegment(out, size, pts[k]!, pts[k + 1]!, r, id, veg);
      }
    }
  }
  return out;
}

/**
 * The features plus the aerial photo trees (REQ-045) that are not within
 * 3 m of a mapped single tree.
 */
function withPhotoTrees(features: AreaFeature[], trees?: Array<[number, number]>): AreaFeature[] {
  if (!trees?.length) return features;
  const mapped = features.filter((f) => f.kind === 'tree').map((f) => f.line![0]!);
  const extra: AreaFeature[] = [];
  for (const [e, n] of trees) {
    if (mapped.some(([x, z]) => (x - e) ** 2 + (z - n) ** 2 < 9)) continue;
    extra.push({ kind: 'tree', line: [[e, n]] });
  }
  return [...features, ...extra];
}

/** OSM kinds the aerial photo ground (REQ-045) replaces. */
const PHOTO_KINDS: ReadonlySet<FeatureKind> = new Set<FeatureKind>([
  'field',
  'meadow',
  'forest',
  'grass',
  'park',
  'orchard',
  'scrub',
  'flowerbed',
]);

/** Vegetation class a feature gives its cells (REQ-039). */
export function vegOf(f: AreaFeature): number {
  if (f.kind === 'forest' && f.conifer) return VEG_CONIFER_FOREST;
  return KIND_VEG[f.kind] ?? VEG.none;
}

/** Call `visit` with the grid index of every column inside the rings. */
export function forEachInRings(
  size: number,
  rings: Array<Array<[number, number] | number[]>>,
  visit: (index: number) => void,
): void {
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const ring of rings) {
    for (const p of ring) {
      z0 = Math.min(z0, p[1]!);
      z1 = Math.max(z1, p[1]!);
    }
  }
  const from = Math.max(0, Math.floor(z0));
  const to = Math.min(size - 1, Math.ceil(z1));
  const xs: number[] = [];
  for (let row = from; row <= to; row++) {
    const zc = row + 0.5;
    xs.length = 0;
    for (const ring of rings) {
      for (let k = 0; k < ring.length; k++) {
        const a = ring[k]!;
        const b = ring[(k + 1) % ring.length]!;
        const [ax, az] = [a[0]!, a[1]!];
        const [bx, bz] = [b[0]!, b[1]!];
        if (az <= zc === bz <= zc) continue;
        xs.push(ax + ((zc - az) / (bz - az)) * (bx - ax));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil(xs[k]! - 0.5));
      const c1 = Math.min(size - 1, Math.floor(xs[k + 1]! - 0.5));
      for (let c = c0; c <= c1; c++) visit(row * size + c);
    }
  }
}

/** Mark columns whose centre lies within r of segment a-b. */
export function strokeSegment(
  out: Uint8Array,
  size: number,
  a: [number, number],
  b: [number, number],
  r: number,
  id: number,
  /** Optional vegetation classes, cleared under the line. */
  veg?: Uint8Array,
): void {
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - r));
  const x1 = Math.min(size - 1, Math.ceil(Math.max(a[0], b[0]) + r));
  const z0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - r));
  const z1 = Math.min(size - 1, Math.ceil(Math.max(a[1], b[1]) + r));
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz || 1;
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - a[0];
      const pz = z + 0.5 - a[1];
      const t = Math.max(0, Math.min(1, (px * dx + pz * dz) / len2));
      const ex = px - t * dx;
      const ez = pz - t * dz;
      if (ex * ex + ez * ez <= r * r) {
        out[z * size + x] = id;
        if (veg) veg[z * size + x] = 0;
      }
    }
  }
}

/** Bilinear terrain height (metres) at a point in metres from the centre. */
export function sampleHeight(src: AreaSource, east: number, north: number): number {
  const n = src.samples;
  const fx = Math.max(0, Math.min(n - 1.0001, east + src.halfSize));
  const fz = Math.max(0, Math.min(n - 1.0001, north + src.halfSize));
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const u = fx - i;
  const v = fz - j;
  const h = (a: number, b: number) => src.heights[b * n + a]!;
  return (
    h(i, j) * (1 - u) * (1 - v) +
    h(i + 1, j) * u * (1 - v) +
    h(i, j + 1) * (1 - u) * v +
    h(i + 1, j + 1) * u * v
  );
}

/** Storey height used to count floors from the wall height, metres. */
const STOREY_M = 3.5;

/** A small stable hash of a string (FNV-1a). */
function idHash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** How a building looks by its use (REQ-041). */
export interface BuildingStyle {
  wall: number;
  /** Plain roof bricks: flat roofs and flat parts of pitched roofs. */
  flatRoof: number;
  /** Material of slope and ridge bricks. */
  slope: number;
  windows: 'ribbon' | 'single' | 'none';
}

/**
 * Colour groups by the ALKIS building use code (REQ-041, grouping
 * proposed): homes are plastered with tiled roofs; garages, sheds and
 * other ancillary structures are grey concrete without windows; schools
 * and other public buildings keep the light walls with window ribbons and
 * tiled roofs; business buildings have grey roofs. Pitched roofs of
 * homes are red or grey (owner request 2026-12-12), about one in three
 * grey, picked from the building id so all parts of a building match.
 */
export function buildingStyle(use: string | undefined, id = ''): BuildingStyle {
  const { wall, roof, tile, plaster, concrete } = BLOCK_IDS;
  if (!use) return { wall, flatRoof: roof, slope: tile, windows: 'ribbon' };
  const [group, code] = use.split('_');
  const n = Number(code);
  if (group === '31001' && n >= 1000 && n < 2000) {
    const grey = idHash(id.split('#')[0]!) % 3 === 0;
    return { wall: plaster, flatRoof: roof, slope: grey ? roof : tile, windows: 'single' };
  }
  if (group !== '31001' || (n >= 2460 && n < 2470) || (n >= 2700 && n < 2800)) {
    return { wall: concrete, flatRoof: roof, slope: roof, windows: 'none' };
  }
  if (n >= 3000 && n < 4000) return { wall, flatRoof: roof, slope: tile, windows: 'ribbon' };
  return { wall, flatRoof: roof, slope: roof, windows: 'ribbon' };
}

/**
 * Stamp one LoD2 building part (REQ-036): brick walls on the outline
 * with windows per floor and solid corners, a hollow inside on a paved
 * floor, and the roof: a flat roof slab one brick thick at the eaves
 * height, or for a pitched roof (REQ-041) slope and ridge bricks
 * following the LoD2 roof surfaces, with gable walls up to the roof.
 * Colours follow the building's use. The terrain inside the outline is
 * levelled to the floor: gravel plates fill dips, higher ground is cut
 * away.
 */
export function stampAreaBuilding(
  world: VoxelWorld,
  b: AreaBuilding,
  toPlates: (heightM: number) => number,
  /** The building's one slope run (REQ-041); from this part if omitted. */
  run?: number,
  /** Ground and the cells of all canopies together (REQ-052, REQ-069). */
  canopies?: CanopyGround,
): void {
  const size = world.sizeX;
  if (isCanopy(b) && canopies) {
    stampCanopy(world, b, toPlates, canopies);
    return;
  }
  const half = size / 2;
  const gx = (m: number) => m / METERS_PER_STUD + half;
  const inside = new Set<number>();
  forEachInRings(size, b.rings.map((r) => r.map(([x, z]) => [gx(x), gx(z)])), (c) =>
    inside.add(c),
  );
  if (inside.size === 0) return;
  const P = PLATES_PER_BRICK;
  // Floor level: first air layer above the ground, on a brick boundary.
  const base = Math.ceil(toPlates(b.ground) / P) * P;
  const wallBricks = Math.max(2, Math.round((b.eaves - b.ground) / METERS_PER_BRICK) - 1);
  const floors = Math.max(1, Math.round((b.eaves - b.ground) / STOREY_M));
  const floorBricks = Math.max(3, Math.floor(wallBricks / floors));
  const style = buildingStyle(b.use, b.id);
  if (b.look?.roof) style.flatRoof = BLOCK_IDS[b.look.roof];
  const { window: glass, paved, gravel } = BLOCK_IDS;
  const hasCol = (x: number, z: number) =>
    x >= 0 && z >= 0 && x < size && z < size && inside.has(z * size + x);
  const roof = b.look?.flat ? null : pitchedRoof(b, inside, size, base, toPlates, run);
  const material = SLOPE_MATERIALS.indexOf(style.slope);
  // A roof-only structure (ALKIS 51009_1610, Überdachung; REQ-052): only
  // the top brick row, held by posts at its corners and about every 12
  // studs along its edges.
  const canopy = isCanopy(b);
  for (const c of inside) {
    const cx = c % size;
    const cz = Math.floor(c / size);
    const x = cx - half;
    const z = cz - half;
    // Level the ground under the building.
    let top = world.height;
    while (top > 0 && getBlock(world, x, top - 1, z) === BLOCK_IDS.air) top--;
    for (let y = base; y < top; y++) setBlock(world, x, y, z, BLOCK_IDS.air);
    for (let y = top; y < base - 1; y++) setBlock(world, x, y, z, gravel);
    setBlock(world, x, base - 1, z, paved);
    const perimeter =
      !hasCol(cx - 1, cz) || !hasCol(cx + 1, cz) || !hasCol(cx, cz - 1) || !hasCol(cx, cz + 1);
    // A real corner has most of its eight neighbours outside; the steps of
    // a slanted wall have only three, so they keep their windows.
    let outside = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) if ((dx || dz) && !hasCol(cx + dx, cz + dz)) outside++;
    }
    const corner = outside >= 5;
    const brick = (row: number, id: number) => {
      for (let p = 0; p < P; p++) setBlock(world, x, base + row * P + p, z, id);
    };
    if (canopy) {
      const cell = roof?.cells.get(c);
      const row = cell ? cell.top.row : wallBricks;
      const post = corner || (perimeter && (cx + cz) % 12 === 0);
      if (post) for (let r = 0; r < row; r++) brick(r, style.wall);
      const s = cell?.top.slope;
      brick(row, s ? slopeId(material, s.dir, s.form) : style.flatRoof);
      continue;
    }
    if (perimeter) {
      const single = (((x + z) % 3) + 3) % 3 === 1;
      for (let row = 0; row < wallBricks; row++) {
        const r = row % floorBricks;
        const ribbon = r >= 2 && r <= floorBricks - 3 && row < floors * floorBricks;
        const glazed =
          ribbon && !corner && (style.windows === 'ribbon' || (style.windows === 'single' && single));
        // The row under a window ribbon may be an accent (REQ-051).
        const accent = b.look?.accent && r === 1 && row < floors * floorBricks;
        brick(row, glazed ? glass : accent ? BLOCK_IDS[b.look!.accent!] : style.wall);
      }
    }
    const cell = roof?.cells.get(c);
    if (!cell) {
      brick(wallBricks, style.flatRoof);
      const detail = roofDetail(b.look, cx, cz, hasCol);
      if (detail !== null) setBlock(world, x, base + (wallBricks + 1) * P, z, detail);
      continue;
    }
    // Pitched roof: the top brick, and below it down to the lowest
    // neighbour (or the wall top at the outline) so no gaps open; the
    // outline below the roof is gable wall.
    const from = perimeter ? wallBricks : Math.min(cell.fillFrom, cell.top.row);
    for (let row = from; row < cell.top.row; row++) {
      brick(row, perimeter ? style.wall : style.flatRoof);
    }
    const s = cell.top.slope;
    brick(cell.top.row, s ? slopeId(material, s.dir, s.form) : style.flatRoof);
  }
  if (!roof) return;
  // The overhang: roof bricks only, one stud outside the walls, where
  // nothing else stands.
  for (const [c, cell] of roof.cells) {
    if (inside.has(c)) continue;
    const x = (c % size) - half;
    const z = Math.floor(c / size) - half;
    const y = base + cell.top.row * P;
    let free = true;
    for (let p = 0; p < P; p++) if (getBlock(world, x, y + p, z) !== BLOCK_IDS.air) free = false;
    if (!free) continue;
    const s = cell.top.slope;
    const id = s ? slopeId(material, s.dir, s.form) : style.flatRoof;
    for (let p = 0; p < P; p++) setBlock(world, x, y + p, z, id);
  }
  // Ridge bricks on top of the faces' stud rows (REQ-042).
  for (const { c, row, dir, form } of roof.caps) {
    const x = (c % size) - half;
    const z = Math.floor(c / size) - half;
    const y = base + row * P;
    if (getBlock(world, x, y, z) !== BLOCK_IDS.air) continue;
    for (let p = 0; p < P; p++) setBlock(world, x, y + p, z, slopeId(material, dir, form));
  }
  // The stud rows of slope bricks under the next course (REQ-042).
  for (const { c, row, dir } of roof.studs) {
    const sx = (c % size) - half;
    const sz = Math.floor(c / size) - half;
    if (!inside.has(c) && getBlock(world, sx, base + row * P, sz) !== BLOCK_IDS.air) continue;
    for (let p = 0; p < P; p++) {
      setBlock(world, (c % size) - half, base + row * P + p, Math.floor(c / size) - half, slopeId(material, dir, TOP_FORM));
    }
  }
  // Cells that do not form a real piece become plain bricks.
  let x0 = size;
  let z0 = size;
  let x1 = 0;
  let z1 = 0;
  for (const c of inside) {
    x0 = Math.min(x0, c % size);
    x1 = Math.max(x1, c % size);
    z0 = Math.min(z0, Math.floor(c / size));
    z1 = Math.max(z1, Math.floor(c / size));
  }
  fixSlopeCells(world, x0 - half - 1, z0 - half - 1, x1 - half + 1, z1 - half + 1, base, world.height, P);
}

/** Ground under the canopies and the cells they cover together. */
export interface CanopyGround {
  /** First air layer of every column before anything was built. */
  tops: Uint16Array;
  /** Cells covered by any canopy. */
  cells: Set<number>;
  /** Cells with a post (canopyPosts). */
  posts: Set<number>;
}

/** Studs around a cell over which the canopy roof averages the ground. */
const CANOPY_SMOOTH = 4;
/** Studs between posts along a canopy's open edges (REQ-052). */
const CANOPY_POST_SPACING = 12;
/** Fewest studs (along x plus z) between two canopy posts. */
const CANOPY_POST_GAP = 5;

/**
 * Cells covered by any canopy of the list, in the world's grid.
 */
export function canopyCells(size: number, buildings: AreaBuilding[]): Set<number> {
  const half = size / 2;
  const gx = (m: number) => m / METERS_PER_STUD + half;
  const cells = new Set<number>();
  for (const b of buildings) {
    if (!isCanopy(b)) continue;
    forEachInRings(size, b.rings.map((r) => r.map(([x, z]) => [gx(x), gx(z)])), (c) => cells.add(c));
  }
  return cells;
}

/**
 * Where the canopies' posts stand (REQ-052, REQ-069): at the corners of
 * their outlines and about every 12 studs along their edges, but only on
 * the outer edge of all canopies together (so none stands inside a
 * crossing or where walkways meet), not next to a building (its wall
 * carries the roof and its doors stay free) and not closer than a few
 * studs to another post.
 */
export function canopyPosts(size: number, canopies: AreaBuilding[], buildings: AreaBuilding[]): Set<number> {
  const half = size / 2;
  const cells = canopyCells(size, canopies);
  const walls = canopyCells(size, buildings.map((b) => ({ ...b, use: CANOPY_USE })));
  const covered = (x: number, z: number) =>
    x >= 0 && z >= 0 && x < size && z < size && cells.has(z * size + x);
  const edge = (x: number, z: number) =>
    covered(x, z) && (!covered(x - 1, z) || !covered(x + 1, z) || !covered(x, z - 1) || !covered(x, z + 1));
  const nearWall = (x: number, z: number) => {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) if (walls.has((z + dz) * size + x + dx)) return true;
    }
    return false;
  };
  const posts = new Set<number>();
  const taken: Array<[number, number]> = [];
  const place = (fx: number, fz: number) => {
    // The nearest outer edge cell within a stud of the point.
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = Math.floor(fx) + dx;
        const z = Math.floor(fz) + dz;
        if (!edge(x, z)) continue;
        const d = (x + 0.5 - fx) ** 2 + (z + 0.5 - fz) ** 2;
        if (d < bestD) [best, bestD] = [[x, z], d];
      }
    }
    if (!best || nearWall(best[0], best[1])) return;
    if (taken.some(([x, z]) => Math.abs(x - best![0]) + Math.abs(z - best![1]) < CANOPY_POST_GAP)) return;
    taken.push(best);
    posts.add(best[1] * size + best[0]);
  };
  const toGrid = (m: number) => m / METERS_PER_STUD + half;
  for (const b of canopies) {
    for (const ring of b.rings) {
      const pts = ring.map(([x, z]) => [toGrid(x), toGrid(z)] as [number, number]);
      // Corners first, then along the edges.
      for (const [x, z] of pts) place(x, z);
      for (let k = 0; k < pts.length; k++) {
        const [ax, az] = pts[k]!;
        const [bx, bz] = pts[(k + 1) % pts.length]!;
        const length = Math.hypot(bx - ax, bz - az);
        const parts = Math.round(length / CANOPY_POST_SPACING);
        for (let p = 1; p < parts; p++) place(ax + ((bx - ax) * p) / parts, az + ((bz - az) * p) / parts);
      }
    }
  }
  return posts;
}

/**
 * A roof-only structure (REQ-052) that follows the ground (REQ-069): the
 * terrain under it stays as it is; the roof, one brick thick, keeps its
 * height above the ground averaged over a few studs, so it rises
 * gently with the landscape instead of cutting into it. Posts stand only
 * at the outer corners and along the outer edges of all canopies
 * together, so none blocks the way where walkways meet or cross.
 */
function stampCanopy(
  world: VoxelWorld,
  b: AreaBuilding,
  toPlates: (heightM: number) => number,
  { tops, cells, posts }: CanopyGround,
): void {
  const size = world.sizeX;
  const half = size / 2;
  const gx = (m: number) => m / METERS_PER_STUD + half;
  const inside: number[] = [];
  forEachInRings(size, b.rings.map((r) => r.map(([x, z]) => [gx(x), gx(z)])), (c) => inside.push(c));
  if (inside.length === 0) return;
  const P = PLATES_PER_BRICK;
  const style = buildingStyle(b.use, b.id);
  if (b.look?.roof) style.flatRoof = BLOCK_IDS[b.look.roof];
  // Clear height under the roof, in plates (at least two bricks).
  const clear = Math.max(2 * P, toPlates(b.eaves) - toPlates(b.ground) - P);
  const covered = (x: number, z: number) =>
    x >= 0 && z >= 0 && x < size && z < size && cells.has(z * size + x);
  for (const c of inside) {
    const cx = c % size;
    const cz = Math.floor(c / size);
    // Ground averaged over the canopy cells nearby.
    let sum = 0;
    let n = 0;
    for (let dz = -CANOPY_SMOOTH; dz <= CANOPY_SMOOTH; dz++) {
      for (let dx = -CANOPY_SMOOTH; dx <= CANOPY_SMOOTH; dx++) {
        if (!covered(cx + dx, cz + dz)) continue;
        sum += tops[(cz + dz) * size + cx + dx]!;
        n++;
      }
    }
    const ground = tops[c]!;
    // Never lower than the ground right here allows.
    const roof = Math.max(Math.round(sum / n) + clear, ground + 2 * P);
    const x = cx - half;
    const z = cz - half;
    for (let y = ground; y < roof; y++) setBlock(world, x, y, z, BLOCK_IDS.air);
    if (posts.has(c)) for (let y = ground; y < roof; y++) setBlock(world, x, y, z, style.wall);
    for (let p = 0; p < P; p++) setBlock(world, x, roof + p, z, style.flatRoof);
  }
}

/** Roof-only structures (REQ-052): ALKIS use 51009_1610, Überdachung. */
export function isCanopy(b: { use?: string | undefined }): boolean {
  return b.use === CANOPY_USE;
}

const CANOPY_USE = '51009_1610';

/**
 * The plate on a flat roof cell (REQ-044), or null: solar panels in rows
 * two studs deep with a one-stud gap, one stud in from the roof edge;
 * skylights every four studs.
 */
function roofDetail(
  look: BuildingLook | undefined,
  cx: number,
  cz: number,
  hasCol: (x: number, z: number) => boolean,
): number | null {
  if (!look) return null;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) if (!hasCol(cx + dx, cz + dz)) return null;
  }
  if (look.solar && cz % 3 !== 0) return BLOCK_IDS.solar;
  if (look.skylights && cx % 4 === 2 && cz % 4 === 2) return BLOCK_IDS.window;
  return null;
}

/**
 * Lattice fences (REQ-043) on the outline cells of large sports grounds:
 * stacked elements two bricks high on the surface, where nothing else
 * stands.
 */
function stampSportFences(
  world: VoxelWorld,
  features: AreaFeature[],
  tops: ArrayLike<number>,
  options: SportFences,
): void {
  const size = world.sizeX;
  const half = size / 2;
  const gx = (m: number) => m / METERS_PER_STUD + half;
  // Gates (REQ-088): no fence within half a gate width of a gate point.
  const gateR = (options.gateWidth ?? GATE_WIDTH) / 2 / METERS_PER_STUD;
  const gates = (options.gates ?? []).map(([e, n]) => [gx(e), gx(n)] as const);
  const inGate = (cx: number, cz: number) => gates.some(([gxm, gzm]) => Math.hypot(cx + 0.5 - gxm, cz + 0.5 - gzm) <= gateR);
  const height = options.elements * 2 * PLATES_PER_BRICK;
  for (const f of features) {
    if (f.kind !== 'sport' || !f.rings?.length) continue;
    let area = 0;
    const r = f.rings[0]!;
    for (let i = 0; i < r.length; i++) {
      const [x0, z0] = r[(i + r.length - 1) % r.length]!;
      const [x1, z1] = r[i]!;
      area += x0 * z1 - x1 * z0;
    }
    if (Math.abs(area) / 2 < options.minArea) continue;
    const inside = new Set<number>();
    forEachInRings(size, f.rings.map((ring) => ring.map(([x, z]) => [gx(x), gx(z)])), (c) => inside.add(c));
    for (const c of inside) {
      const cx = c % size;
      const cz = Math.floor(c / size);
      const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => !inside.has((cz + dz!) * size + cx + dx!));
      if (!edge || inGate(cx, cz)) continue;
      const base = tops[c]!;
      for (let y = base; y < base + height && y < world.height; y++) {
        if (getBlock(world, cx - half, y, cz - half) !== BLOCK_IDS.air) break;
        setBlock(world, cx - half, y, cz - half, BLOCK_IDS.fence);
      }
    }
  }
}

/**
 * Raised planting beds (REQ-051): over each rectangle (metres) a wooden
 * border one brick high and flowers inside at the same height, on the
 * surface where nothing else stands.
 */
function stampBeds(
  world: VoxelWorld,
  beds: Array<[number, number, number, number]>,
  tops: ArrayLike<number>,
): void {
  const size = world.sizeX;
  const half = size / 2;
  const cell = (m: number) => Math.floor(m / METERS_PER_STUD + half);
  for (const [w, s, e, n] of beds) {
    const x0 = cell(w);
    const x1 = cell(e);
    const z0 = cell(s);
    const z1 = cell(n);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        if (cx < 0 || cz < 0 || cx >= size || cz >= size) continue;
        const border = cx === x0 || cx === x1 || cz === z0 || cz === z1;
        const base = tops[cz * size + cx]!;
        for (let y = base; y < base + PLATES_PER_BRICK && y < world.height; y++) {
          if (getBlock(world, cx - half, y, cz - half) !== BLOCK_IDS.air) break;
          setBlock(world, cx - half, y, cz - half, border ? BLOCK_IDS.wood : BLOCK_IDS.flowers);
        }
      }
    }
  }
}

/** The cells and the ring of cells around them (eight neighbours). */
function withRing(cells: Set<number>, size: number): Set<number> {
  const out = new Set(cells);
  for (const c of cells) {
    const x = c % size;
    const z = Math.floor(c / size);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const nz = z + dz;
        if (nx >= 0 && nz >= 0 && nx < size && nz < size) out.add(nz * size + nx);
      }
    }
  }
  return out;
}

/**
 * Top bricks of a pitched roof per column (REQ-041) and the stud rows of
 * its slope bricks (REQ-042), or null for a flat roof. `fillFrom` is the
 * lowest top row among the column's neighbours.
 */
function pitchedRoof(
  b: AreaBuilding,
  inside: Set<number>,
  size: number,
  base: number,
  toPlates: (heightM: number) => number,
  run?: number,
): {
  cells: Map<number, { top: RoofTop; fillFrom: number }>;
  studs: RoofCourses['studs'];
  caps: RoofCourses['caps'];
} | null {
  if (b.roof === 1000 || !b.roofs?.length) return null;
  const raw = roofPlanes(b.roofs);
  if (raw.length === 0) return null;
  // One pitch for the whole building (owner request 2026-12-12).
  const r = run ?? buildingRun(raw);
  const planes = r > 0 ? withPitch(raw, r) : raw;
  const half = size / 2;
  // Floor in metres on the same plate datum as the terrain.
  const floorM = b.ground + ((base - toPlates(b.ground)) * METERS_PER_BRICK) / PLATES_PER_BRICK;
  const cols = new Map<number, RoofColumn>();
  // The roof hangs one stud over the walls (owner request 2026-12-12).
  for (const c of withRing(inside, size)) {
    const e = ((c % size) - half + 0.5) * METERS_PER_STUD;
    const n = (Math.floor(c / size) - half + 0.5) * METERS_PER_STUD;
    const col = roofColumn(planes, e, n, floorM, METERS_PER_STUD);
    if (col) cols.set(c, col);
  }
  const { tops, studs, caps } = roofCourses(cols, size);
  const result = new Map<number, { top: RoofTop; fillFrom: number }>();
  for (const [c, top] of tops) {
    let fillFrom = top.row;
    for (const d of [1, -1, size, -size]) {
      const other = tops.get(c + d);
      fillFrom = Math.min(fillFrom, other ? other.row : top.row);
    }
    result.set(c, { top, fillFrom });
  }
  return { cells: result, studs, caps };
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
]);

/**
 * Trees and bushes of the toy-brick area (REQ-039): on a jittered grid in
 * vegetation areas, along tree rows and at mapped single trees, never on
 * building footprints. `tops` holds each column's first air layer.
 */
function plantAreaTrees(
  world: VoxelWorld,
  features: readonly AreaFeature[],
  surfaces: Uint8Array,
  veg: Uint8Array,
  tops: Uint16Array,
  bushes: ReadonlyArray<readonly [number, number]> = [],
): void {
  const size = world.sizeX;
  const half = size / 2;
  const gx = (m: number) => m / METERS_PER_STUD + half;
  const buildings = new Uint8Array(size * size);
  for (const f of features) {
    if (f.kind !== 'building' || !f.rings) continue;
    forEachInRings(size, f.rings.map((r) => r.map(([x, z]) => [gx(x), gx(z)])), (c) => {
      buildings[c] = 1;
    });
  }
  const plant = (c: number, p: Plant) => {
    const x = (c % size) - half;
    const z = Math.floor(c / size) - half;
    if (p.kind === 'bush') stampBush(world, x, z, tops[c]!, p.variant);
    else stampTree(world, x, z, tops[c]!, p);
  };
  for (let c = 0; c < size * size; c++) {
    if (!veg[c] || buildings[c] || !PLANTABLE.has(surfaces[c]!)) continue;
    const p = plantAt(veg[c]!, (c % size) - half, Math.floor(c / size) - half, METERS_PER_STUD);
    if (p) plant(c, p);
  }
  for (const f of features) {
    if (f.kind !== 'tree' && f.kind !== 'treerow') continue;
    const pts = f.kind === 'tree' ? (f.line ?? []).slice(0, 1) : pointsAlong(f.line ?? [], TREE_ROW_SPACING);
    for (const [x, z] of pts) {
      const cx = Math.floor(gx(x));
      const cz = Math.floor(gx(z));
      if (cx < 0 || cz < 0 || cx >= size || cz >= size) continue;
      const c = cz * size + cx;
      if (buildings[c] || NO_TREE.has(surfaces[c]!)) continue;
      plant(c, {
        kind: f.conifer ? 'conifer' : 'tree',
        variant: Math.floor(hash01(cx, cz, 78) * 256),
      });
    }
  }
  // Hedges and shrubs from the aerial photos (REQ-045).
  for (const [x, z] of bushes) {
    const cx = Math.floor(gx(x));
    const cz = Math.floor(gx(z));
    if (cx < 0 || cz < 0 || cx + 3 >= size || cz + 3 >= size) continue;
    const c = cz * size + cx;
    if (buildings[c] || NO_TREE.has(surfaces[c]!)) continue;
    plant(c, { kind: 'bush', variant: Math.floor(hash01(cx, cz, 79) * 256) });
  }
}

/** First brick-aligned layer at or above `top`; plates fill the gap. */
function alignedBase(world: VoxelWorld, x: number, z: number, top: number): number {
  const base = Math.ceil(top / PLATES_PER_BRICK) * PLATES_PER_BRICK;
  // The trunk reaches down to the ground, not the ground up to the trunk
  // (REQ-049).
  for (let y = top; y < base; y++) setBlock(world, x, y, z, BLOCK_IDS.wood);
  return base;
}

/** Fill one brick level (three plates) with leaves where it is air. */
function leafBrick(world: VoxelWorld, x: number, y: number, z: number): void {
  if (getBlock(world, x, y, z) !== BLOCK_IDS.air) return;
  for (let p = 0; p < PLATES_PER_BRICK; p++) setBlock(world, x, y + p, z, BLOCK_IDS.leaves);
}

/**
 * A toy-brick tree (REQ-039): a trunk of wood bricks and a round crown of
 * leaf bricks (a cone for conifers).
 */
export function stampTree(
  world: VoxelWorld,
  x: number,
  z: number,
  top: number,
  plant: Plant,
): void {
  const P = PLATES_PER_BRICK;
  const shape = brickTreeShape(plant.variant);
  const conifer = plant.kind === 'conifer';
  const base = alignedBase(world, x, z, top);
  const trunk = conifer ? shape.trunk - 2 : shape.trunk;
  const crown = conifer ? shape.crown + 4 : shape.crown;
  for (let b = 0; b < trunk + crown - 1; b++) {
    for (let p = 0; p < P; p++) setBlock(world, x, base + b * P + p, z, BLOCK_IDS.wood);
  }
  const crownBase = base + (trunk - 2) * P;
  for (let k = 0; k < crown + 1; k++) {
    // Sphere-like layers, or a cone for conifers.
    const t = (k + 0.5) / (crown + 1);
    const r = conifer
      ? shape.radius * (1 - t) + 0.5
      : shape.radius * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)) + 0.5;
    const ri = Math.floor(r);
    for (let dz = -ri; dz <= ri; dz++) {
      for (let dx = -ri; dx <= ri; dx++) {
        if (dx * dx + dz * dz > r * r) continue;
        leafBrick(world, x + dx, crownBase + k * P, z + dz);
      }
    }
  }
}

/**
 * A bush (REQ-039): two to three studs wide, two bricks of leaves on a
 * short stem down to the ground (REQ-049).
 */
export function stampBush(
  world: VoxelWorld,
  x: number,
  z: number,
  top: number,
  variant: number,
): void {
  const w = 2 + (variant % 2);
  const base = alignedBase(world, x, z, top);
  for (let dz = 0; dz < w; dz++) {
    for (let dx = 0; dx < w; dx++) {
      const corner = (dx === 0 || dx === w - 1) && (dz === 0 || dz === w - 1);
      for (let b = 0; b < (corner && w > 2 ? 1 : 2); b++) {
        leafBrick(world, x + dx, base + b * PLATES_PER_BRICK, z + dz);
      }
    }
  }
}

/**
 * Plate layer of the first air above a terrain height, for an area with
 * `depth` metres of ground below `datum` (as compileArea counts).
 */
export function plateLayerOf(depth: number, datum: number): (heightM: number) => number {
  const depthPlates = Math.ceil(depth / METERS_PER_BRICK) * PLATES_PER_BRICK;
  const plateM = METERS_PER_BRICK / PLATES_PER_BRICK;
  return (h) => depthPlates + Math.round((h - datum) / plateM) + 1;
}

/** Compile an area into a voxel world (REQ-036, REQ-037). */
export function compileArea(src: AreaSource): VoxelWorld {
  const size = areaGridSize(src.halfSize);
  const half = size / 2;
  const plateM = METERS_PER_BRICK / PLATES_PER_BRICK;
  const veg = new Uint8Array(size * size);
  const surfaces = rasterizeSurfaces(
    size,
    src.features,
    'grass',
    veg,
    src.ground ? { samples: src.samples, classes: src.ground } : undefined,
  );
  let minH = Infinity;
  let maxH = -Infinity;
  for (const h of src.heights) {
    minH = Math.min(minH, h);
    maxH = Math.max(maxH, h);
  }
  if (src.datum !== undefined) {
    if (src.datum > minH) throw new Error('area datum above the lowest point');
    minH = src.datum;
  }
  const depthPlates = Math.ceil(src.depth / METERS_PER_BRICK) * PLATES_PER_BRICK;
  // First air layer of every column.
  const tops = new Uint16Array(size * size);
  for (let gz = 0; gz < size; gz++) {
    for (let gx = 0; gx < size; gx++) {
      const east = (gx + 0.5 - half) * METERS_PER_STUD;
      const north = (gz + 0.5 - half) * METERS_PER_STUD;
      const rel = sampleHeight(src, east, north) - minH;
      tops[gz * size + gx] = depthPlates + Math.round(rel / plateM) + 1;
    }
  }
  const height =
    depthPlates +
    Math.ceil((maxH - minH + src.headroom) / METERS_PER_BRICK) * PLATES_PER_BRICK;
  const centre = tops[half * size + half]!;
  const world = createWorld(
    size,
    size,
    height,
    centre,
    src.region ? regionChunkMask(src.region, size) : undefined,
  );
  const dirt = BLOCK_IDS.dirt;
  const underlayOf = BLOCK_NAMES.map((n) => BLOCK_IDS[UNDERLAY[n] ?? 'earth']);
  // Dirt bricks end on a brick boundary; the underlay plates fill up to
  // the surface plate, so no brick is cut by the surface (REQ-028).
  const dirtTop = (t: number) =>
    Math.floor((t - 1 - 2) / PLATES_PER_BRICK) * PLATES_PER_BRICK;
  for (let cz = 0; cz < world.chunksZ; cz++) {
    for (let cx = 0; cx < world.chunksX; cx++) {
      const chunk = world.chunks[cz * world.chunksX + cx];
      // Outside the toy-brick region (REQ-047): Duplo surroundings.
      if (!chunk) continue;
      let lo = Infinity;
      let hi = 0;
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          const t = tops[(cz * CHUNK_SIZE + lz) * size + cx * CHUNK_SIZE + lx]!;
          lo = Math.min(lo, dirtTop(t));
          hi = Math.max(hi, t);
        }
      }
      chunk.fill = dirt;
      chunk.base = lo;
      chunk.layers = hi - lo;
      chunk.data = new Uint8Array(chunk.layers * CHUNK_SIZE * CHUNK_SIZE);
      chunk.shape = new Uint16Array(chunk.data.length);
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          const g = (cz * CHUNK_SIZE + lz) * size + cx * CHUNK_SIZE + lx;
          const t = tops[g]!;
          const surface = surfaces[g]!;
          const underlay = underlayOf[surface]!;
          const d = dirtTop(t);
          // Water is one brick deep and can be walked into (REQ-039).
          const waterFrom = surface === BLOCK_IDS.water ? t - PLATES_PER_BRICK : t;
          for (let y = lo; y < t; y++) {
            const id =
              y === t - 1 || y >= waterFrom ? surface : y >= d ? underlay : dirt;
            chunk.data[((y - lo) * CHUNK_SIZE + lz) * CHUNK_SIZE + lx] = id;
          }
        }
      }
    }
  }
  plantAreaTrees(
    world,
    withPhotoTrees(src.features, src.photoTrees),
    surfaces,
    veg,
    tops,
    src.photoBushes,
  );
  if (src.sportFences) stampSportFences(world, src.features, tops, src.sportFences);
  if (src.beds) stampBeds(world, src.beds, tops);
  const toPlates = plateLayerOf(src.depth, minH);
  // One roof angle per building, over all its parts (REQ-041).
  const runs = new Map<string, number>();
  const byBuilding = new Map<string, AreaBuilding[]>();
  // Covered walkways from the map file (REQ-052) join the buildings.
  const added = (c: ExtraBuilding): AreaBuilding => {
    const ground = Math.min(...c.ring.map(([e, n]) => sampleHeight(src, e, n)));
    return {
      id: c.id,
      use: c.use,
      ground,
      eaves: ground + c.height,
      ridge: ground + c.height,
      roof: 1000,
      rings: [c.ring],
      ...(c.look ? { look: c.look } : {}),
    };
  };
  const extra: AreaBuilding[] = [
    ...(src.canopies ?? []).map((c, i) => added({ ...c, id: `canopy${i}`, use: CANOPY_USE })),
    // Buildings missing from LoD2 (REQ-053).
    ...(src.extraBuildings ?? []).map(added),
  ];
  // Canopies first: a building that overlaps one keeps its own bricks.
  const tower = src.waterTower;
  const lod2 = (src.buildings ?? []).filter((b) => !tower || b.id.split('#')[0] !== tower.replaces);
  const buildings = [...extra, ...lod2].sort(
    (a, b) => Number(isCanopy(b)) - Number(isCanopy(a)),
  );
  for (const b of buildings) {
    const key = b.id.split('#')[0]!;
    byBuilding.set(key, [...(byBuilding.get(key) ?? []), b]);
  }
  for (const [key, parts] of byBuilding) {
    runs.set(key, buildingRun(parts.flatMap((b) => (b.roof !== 1000 && b.roofs ? roofPlanes(b.roofs) : []))));
  }
  // All canopies together decide where posts may stand (REQ-069).
  const roofsOnly = buildings.filter((b) => isCanopy(b));
  const canopies: CanopyGround = {
    tops,
    cells: canopyCells(size, roofsOnly),
    posts: canopyPosts(size, roofsOnly, buildings.filter((b) => !isCanopy(b))),
  };
  for (const b of buildings) {
    stampAreaBuilding(world, b, toPlates, runs.get(b.id.split('#')[0]!), canopies);
  }
  if (tower) {
    // The shaft stands on its lowest ground, on a brick boundary.
    const cx = Math.floor(tower.east / METERS_PER_STUD);
    const cz = Math.floor(tower.north / METERS_PER_STUD);
    let ground = Infinity;
    for (let i = 0; i < 8; i++) {
      const r = 2.7;
      ground = Math.min(ground, sampleHeight(src, tower.east + r * Math.cos(i), tower.north + r * Math.sin(i)));
    }
    const base = Math.ceil(toPlates(ground) / PLATES_PER_BRICK) * PLATES_PER_BRICK;
    const door = (tower.door / 180) * Math.PI;
    stampWaterTower(world, cx, cz, base, door);
    world.waterTower = { x: cx, z: cz, base, door };
  }
  world.pieceRecipe = {
    seed: AREA_PIECE_SEED,
    styles: Uint8Array.from(BLOCK_NAMES, (n) =>
      PIECE_STYLES.indexOf(STYLES[n] ?? 'mixed'),
    ),
  };
  applyPieceRecipe(world, PLATES_PER_BRICK);
  return world;
}
