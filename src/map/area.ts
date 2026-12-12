/**
 * Real-area maps (REQ-036): terrain heights on a 1 m grid plus ground
 * features in metres relative to the centre, compiled into chunk-window
 * voxels (REQ-037) at figure scale (REQ-026). Step 1 covers terrain and
 * ground surfaces only; building footprints are paved for orientation.
 */

import { BLOCK_IDS, BLOCK_NAMES, type BlockName } from './blocks.ts';
import { CHUNK_SIZE, createWorld, type VoxelWorld } from './model.ts';
import { applyPieceRecipe, PIECE_STYLES, type PieceStyle } from './pieces.ts';
import { METERS_PER_BRICK, METERS_PER_STUD, PLATES_PER_BRICK } from './scale.ts';

export type FeatureKind =
  | 'grass'
  | 'paved'
  | 'sport'
  | 'playground'
  | 'sand'
  | 'building'
  | 'path'
  | 'street';

export interface AreaFeature {
  kind: FeatureKind;
  /** Polygon rings (outer and holes, even-odd), metres [east, north]. */
  rings?: Array<Array<[number, number]>>;
  /** Centre line of a path or street, metres [east, north]. */
  line?: Array<[number, number]>;
  /** Full width of a line feature in metres. */
  width?: number;
}

/**
 * Draw order: later kinds cover earlier ones, so streets lie on top of
 * parks and playgrounds on top of grass.
 */
const KIND_ORDER: readonly FeatureKind[] = [
  'grass',
  'paved',
  'sport',
  'playground',
  'sand',
  'building',
  'path',
  'street',
];

const KIND_BLOCK: Record<FeatureKind, BlockName> = {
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
  sand: 'earth',
  street: 'gravel',
  paved: 'gravel',
  sport: 'gravel',
  playground: 'gravel',
};

const STYLES: Partial<Record<BlockName, PieceStyle>> = {
  street: 'large',
  sport: 'large',
  gravel: 'single',
  sand: 'single',
};

/** Seed of the piece layout (REQ-029). */
const AREA_PIECE_SEED = 7;

export interface AreaSource {
  name: string;
  /** Half the side of the square area, metres. */
  halfSize: number;
  /** Samples per side of the 1 m height grid (2 * halfSize + 1). */
  samples: number;
  /** Terrain heights in metres, row by row from south-west. */
  heights: Float32Array;
  features: AreaFeature[];
  /** Diggable ground below the lowest point, metres. */
  depth: number;
  /** Free space above the highest point, metres. */
  headroom: number;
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
): Uint8Array {
  const out = new Uint8Array(size * size).fill(BLOCK_IDS[fallback]);
  const half = size / 2;
  // Metres to grid coordinates (column centres at integer + 0.5).
  const gx = (m: number) => m / METERS_PER_STUD + half;
  const sorted = [...features].sort(
    (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind),
  );
  for (const f of sorted) {
    const id = BLOCK_IDS[KIND_BLOCK[f.kind]];
    if (f.rings) fillRings(out, size, f.rings.map((r) => r.map(([x, z]) => [gx(x), gx(z)])), id);
    if (f.line && f.width) {
      const pts = f.line.map(([x, z]) => [gx(x), gx(z)] as [number, number]);
      const r = f.width / METERS_PER_STUD / 2;
      for (let k = 0; k + 1 < pts.length; k++) strokeSegment(out, size, pts[k]!, pts[k + 1]!, r, id);
    }
  }
  return out;
}

/** Even-odd scanline fill of polygon rings given in grid coordinates. */
function fillRings(
  out: Uint8Array,
  size: number,
  rings: Array<Array<[number, number] | number[]>>,
  id: number,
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
      for (let c = c0; c <= c1; c++) out[row * size + c] = id;
    }
  }
}

/** Mark columns whose centre lies within r of segment a-b. */
function strokeSegment(
  out: Uint8Array,
  size: number,
  a: [number, number],
  b: [number, number],
  r: number,
  id: number,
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
      if (ex * ex + ez * ez <= r * r) out[z * size + x] = id;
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

/** Compile an area into a voxel world (REQ-036, REQ-037). */
export function compileArea(src: AreaSource): VoxelWorld {
  const size = areaGridSize(src.halfSize);
  const half = size / 2;
  const plateM = METERS_PER_BRICK / PLATES_PER_BRICK;
  const surfaces = rasterizeSurfaces(size, src.features);
  let minH = Infinity;
  let maxH = -Infinity;
  for (const h of src.heights) {
    minH = Math.min(minH, h);
    maxH = Math.max(maxH, h);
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
  const world = createWorld(size, size, height, centre);
  const dirt = BLOCK_IDS.dirt;
  const underlayOf = BLOCK_NAMES.map((n) => BLOCK_IDS[UNDERLAY[n] ?? 'earth']);
  // Dirt bricks end on a brick boundary; the underlay plates fill up to
  // the surface plate, so no brick is cut by the surface (REQ-028).
  const dirtTop = (t: number) =>
    Math.floor((t - 1 - 2) / PLATES_PER_BRICK) * PLATES_PER_BRICK;
  for (let cz = 0; cz < world.chunksZ; cz++) {
    for (let cx = 0; cx < world.chunksX; cx++) {
      const chunk = world.chunks[cz * world.chunksX + cx]!;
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
      chunk.shape = new Uint8Array(chunk.data.length);
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          const g = (cz * CHUNK_SIZE + lz) * size + cx * CHUNK_SIZE + lx;
          const t = tops[g]!;
          const surface = surfaces[g]!;
          const underlay = underlayOf[surface]!;
          const d = dirtTop(t);
          for (let y = lo; y < t; y++) {
            const id = y === t - 1 ? surface : y >= d ? underlay : dirt;
            chunk.data[((y - lo) * CHUNK_SIZE + lz) * CHUNK_SIZE + lx] = id;
          }
        }
      }
    }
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
