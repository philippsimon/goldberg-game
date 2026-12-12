/**
 * Chunk mesh geometry (REQ-025): the world is split into CHUNK_SIZE x
 * CHUNK_SIZE block columns; each chunk becomes one mesh containing only
 * faces that border a non-solid cell. Pure so it can be unit-tested and
 * rebuilt cheaply when a block changes.
 */

import { BLOCK_NAMES, hasStuds, isSlope, isSolid, materialOf } from '../map/blocks.ts';
import { cellLayers, samePiece, unpackShape } from '../map/pieces.ts';
import {
  CHUNK_SIZE,
  chunkAt,
  chunkLayerRange,
  DUPLO_BIT,
  getBlock,
  getShape,
  type VoxelWorld,
} from '../map/model.ts';
import { SLOPE_STEP, slopeHeightAt, slopeOf, slopeProfile } from '../map/slopes.ts';
import {
  PLATE_HEIGHT,
  PLATES_PER_BRICK,
  STUD_DIAMETER,
  STUD_HEIGHT,
} from '../map/scale.ts';

export { CHUNK_SIZE };

/** One atlas tile per block id, laid out left to right. */
export const ATLAS_TILES = BLOCK_NAMES.length;

export interface MeshOptions {
  /** World units per grid layer (a plate, REQ-028); 1 for cubic voxels. */
  voxelHeight?: number;
  /** Layers per brick; brick sides span them with one texture tile. */
  platesPerBrick?: number;
  /**
   * Also add studs (REQ-026). Off by default: the renderer builds studs
   * separately with buildStudGeometry so they can be hidden (REQ-031).
   */
  studs?: boolean;
}

/** Sides of the low-poly stud cylinder. */
export const STUD_SEGMENTS = 8;

export interface ChunkGeometry {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

export interface Face {
  normal: [number, number, number];
  corners: Array<[number, number, number]>;
}

// Corners per face, counter-clockwise seen from outside; pushQuad reverses
// them because Babylon treats clockwise as front-facing (verified visually
// in the browser).
export const FACES: readonly Face[] = [
  {
    normal: [1, 0, 0],
    corners: [
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
      [1, 0, 1],
    ],
  },
  {
    normal: [-1, 0, 0],
    corners: [
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
      [0, 0, 0],
    ],
  },
  {
    normal: [0, 1, 0],
    corners: [
      [0, 1, 0],
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
    ],
  },
  {
    normal: [0, -1, 0],
    corners: [
      [0, 0, 1],
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
    ],
  },
  {
    normal: [0, 0, 1],
    corners: [
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
      [0, 0, 1],
    ],
  },
  {
    normal: [0, 0, -1],
    corners: [
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
      [1, 0, 0],
    ],
  },
];

const CORNER_UV: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0, 1],
  [1, 1],
  [1, 0],
];

/** Half a texel inset keeps nearest sampling from bleeding across tiles. */
export const UV_INSET = 0.5 / 16;
/**
 * Inset that skips the tile's one-pixel seam border, used on edges shared
 * with another cell of the same piece (REQ-029).
 */
export const UV_NO_SEAM = 1.5 / 16;

interface FaceAxes {
  /** World axis (0 x, 1 y, 2 z) that u / v run along. */
  uAxis: number;
  vAxis: number;
  /** Neighbor direction along the axis on the t = 0 side. */
  uLow: number;
  vLow: number;
}

/** Derive which world axes a face's u and v follow from its corners. */
function faceAxes(face: Face): FaceAxes {
  const c = face.corners;
  const diff = (a: readonly number[], b: readonly number[]): number =>
    [0, 1, 2].find((i) => a[i] !== b[i])!;
  // CORNER_UV: corner 0 is (0,0), corner 1 is (0,1), corner 3 is (1,0).
  const uAxis = diff(c[0]!, c[3]!);
  const vAxis = diff(c[0]!, c[1]!);
  return {
    uAxis,
    vAxis,
    uLow: c[0]![uAxis] === 0 ? -1 : 1,
    vLow: c[0]![vAxis] === 0 ? -1 : 1,
  };
}

/**
 * Whether a cell hides the face of a neighbor. Out-of-grid cells beside
 * or below the world never face the player, so they hide; above is open.
 * `d` is the direction from the face's own cell to (x, y, z): a slope
 * brick (REQ-041) hides a face only with its full bottom or full back,
 * or, for a slope brick of the same id (`viewer`), with its matching
 * side.
 */
export function hidesFace(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
  d?: readonly [number, number, number],
  viewer = -1,
): boolean {
  if (y >= world.height) return false;
  const h = world.outer ? world.outer.half : world.sizeX / 2;
  const hz = world.outer ? world.outer.half : world.sizeZ / 2;
  if (y < 0 || x < -h || x >= h || z < -hz || z >= hz) return true;
  const id = getBlock(world, x, y, z);
  if (!isSolid(id)) return false;
  if (!isSlope(id)) return true;
  if (!d) return false;
  if (d[1] === 1) return true;
  if (d[1] === -1) return false;
  const c = slopeOf(id)!;
  const [sx, sz] = SLOPE_STEP[c.dir]!;
  const p = slopeProfile(c.form);
  if (!p.ridge && d[0] === sx && d[2] === sz) return p.hi >= 1;
  // Same slope beside: the side faces match.
  return id === viewer && d[0] * sx + d[2] * sz === 0;
}

/** Chunk indices covering the world, starting at the minimum corner. */
export function chunkCount(world: VoxelWorld): { cx: number; cz: number } {
  return {
    cx: Math.ceil(world.sizeX / CHUNK_SIZE),
    cz: Math.ceil(world.sizeZ / CHUNK_SIZE),
  };
}

/**
 * Horizontal distance from a point to the nearest point of a chunk (0 when
 * the point is inside it); used to show studs only nearby (REQ-031).
 */
export function chunkDistance(
  world: VoxelWorld,
  cx: number,
  cz: number,
  x: number,
  z: number,
): number {
  const x0 = cx * CHUNK_SIZE - world.sizeX / 2;
  const z0 = cz * CHUNK_SIZE - world.sizeZ / 2;
  const dx = Math.max(x0 - x, 0, x - (x0 + CHUNK_SIZE));
  const dz = Math.max(z0 - z, 0, z - (z0 + CHUNK_SIZE));
  return Math.hypot(dx, dz);
}

/** Chunk index of a block coordinate. */
export function chunkOf(
  world: VoxelWorld,
  x: number,
  z: number,
): { cx: number; cz: number } {
  return {
    cx: Math.floor((x + world.sizeX / 2) / CHUNK_SIZE),
    cz: Math.floor((z + world.sizeZ / 2) / CHUNK_SIZE),
  };
}

/**
 * Chunks whose mesh can change when the block at (x, z) changes: its own
 * chunk plus any neighbor it borders.
 */
export function affectedChunks(
  world: VoxelWorld,
  x: number,
  z: number,
): Array<{ cx: number; cz: number }> {
  const result = new Map<string, { cx: number; cz: number }>();
  for (const [dx, dz] of [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const c = chunkOf(world, x + dx, z + dz);
    if (!chunkAt(world, c.cx, c.cz)) continue;
    result.set(`${c.cx},${c.cz}`, c);
  }
  return [...result.values()];
}

const FACE_AXES: readonly FaceAxes[] = FACES.map(faceAxes);

export function tileU(id: number, u: number): number {
  return (materialOf(id) + UV_INSET + u * (1 - 2 * UV_INSET)) / ATLAS_TILES;
}

export function tileV(v: number): number {
  return UV_INSET + v * (1 - 2 * UV_INSET);
}

/** Push a quad given counter-clockwise corners seen from outside. */
export function pushQuad(
  geo: ChunkGeometry,
  corners: ReadonlyArray<readonly [number, number, number]>,
  normals: ReadonlyArray<readonly [number, number, number]>,
  uvs: ReadonlyArray<readonly [number, number]>,
): void {
  const base = geo.positions.length / 3;
  for (let i = 0; i < 4; i++) {
    geo.positions.push(...corners[i]!);
    geo.normals.push(...normals[i]!);
    geo.uvs.push(...uvs[i]!);
  }
  // Babylon treats clockwise as front-facing, so reverse the order.
  geo.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
}

/**
 * A low-poly stud cylinder standing on the top face at (x, top, z);
 * `scale` 2 gives the stud of a Duplo-size cell (REQ-038).
 */
export function pushStud(
  geo: ChunkGeometry,
  id: number,
  x: number,
  top: number,
  z: number,
  scale = 1,
): void {
  const r = (STUD_DIAMETER / 2) * scale;
  const cx = x + 0.5 * scale;
  const cz = z + 0.5 * scale;
  const y1 = top + STUD_HEIGHT * scale;
  const ring: Array<[number, number]> = [];
  for (let i = 0; i <= STUD_SEGMENTS; i++) {
    const a = (i / STUD_SEGMENTS) * Math.PI * 2;
    ring.push([Math.cos(a), Math.sin(a)]);
  }
  // Sides, slightly darker by sampling the tile edge (u near 0).
  for (let i = 0; i < STUD_SEGMENTS; i++) {
    const [c0, s0] = ring[i]!;
    const [c1, s1] = ring[i + 1]!;
    const n0 = [c0, 0, s0] as const;
    const n1 = [c1, 0, s1] as const;
    pushQuad(
      geo,
      [
        [cx + c0 * r, top, cz + s0 * r],
        [cx + c0 * r, y1, cz + s0 * r],
        [cx + c1 * r, y1, cz + s1 * r],
        [cx + c1 * r, top, cz + s1 * r],
      ],
      [n0, n0, n1, n1],
      [
        [tileU(id, 0.3), tileV(0.3)],
        [tileU(id, 0.3), tileV(0.7)],
        [tileU(id, 0.7), tileV(0.7)],
        [tileU(id, 0.7), tileV(0.3)],
      ],
    );
  }
  // Top cap as a fan; angles decrease so it faces up (like the +Y face).
  const base = geo.positions.length / 3;
  for (let i = STUD_SEGMENTS - 1; i >= 0; i--) {
    const [c, sn] = ring[i]!;
    geo.positions.push(cx + c * r, y1, cz + sn * r);
    geo.normals.push(0, 1, 0);
    geo.uvs.push(tileU(id, 0.5 + c * 0.3), tileV(0.5 + sn * 0.3));
  }
  for (let k = 1; k < STUD_SEGMENTS - 1; k++) {
    geo.indices.push(base, base + k + 1, base + k);
  }
}

/**
 * Push a convex polygon facing `out` (any vector on its outer side), with
 * its own flat normal.
 */
function pushPolygon(
  geo: ChunkGeometry,
  pts: Array<[number, number, number]>,
  uvs: Array<[number, number]>,
  out: readonly [number, number, number],
): void {
  // Newell's normal: robust for any convex polygon.
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  let n = [nx, ny, nz];
  // Counter-clockwise seen from outside, like the cube faces.
  if (n[0]! * out[0] + n[1]! * out[1] + n[2]! * out[2] < 0) {
    pts.reverse();
    uvs.reverse();
    n = n.map((v) => -v);
  }
  const len = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
  const base = geo.positions.length / 3;
  for (let i = 0; i < pts.length; i++) {
    geo.positions.push(...pts[i]!);
    geo.normals.push(n[0]! / len, n[1]! / len, n[2]! / len);
    geo.uvs.push(...uvs[i]!);
  }
  // Babylon treats clockwise as front-facing: reversed fan.
  for (let k = 1; k < pts.length - 1; k++) geo.indices.push(base, base + k + 1, base + k);
}

/**
 * A slope or ridge brick (REQ-041) whose lowest layer is `y` and which is
 * `layers` layers high: a sloped top, a full bottom and back, sides
 * following the profile, and a low front where the slope does not reach
 * the bottom. Faces against covering neighbors are left out.
 */
export function pushSlope(
  geo: ChunkGeometry,
  world: VoxelWorld,
  id: number,
  x: number,
  y: number,
  z: number,
  layers: number,
  h: number,
  duplo = false,
): void {
  const c = slopeOf(id)!;
  const [sx, sz] = SLOPE_STEP[c.dir]!;
  const along = sx !== 0 ? 0 : 2;
  let p = slopeProfile(c.form);
  if (duplo) {
    // A Duplo slope brick (REQ-041) falls over its whole Duplo cell: this
    // stud column draws its part of the slope.
    const a = along === 0 ? x : z;
    const k = ((a % DUPLO_CELL) + DUPLO_CELL) % DUPLO_CELL;
    const from = sx + sz > 0 ? k : DUPLO_CELL - 1 - k;
    const t0 = from / DUPLO_CELL;
    const t1 = (from + 1) / DUPLO_CELL;
    p = { hi: slopeHeightAt(c.form, t0), lo: slopeHeightAt(c.form, t1), ridge: false };
  }
  const across: [number, number, number] = along === 0 ? [0, 0, 1] : [1, 0, 0];
  const flip = sx + sz < 0;
  // (u along the slope downhill, v across, f fraction of the height).
  const at = (u: number, v: number, f: number): [number, number, number] => {
    const a = flip ? 1 - u : u;
    return along === 0
      ? [x + a, (y + f * layers) * h, z + v]
      : [x + v, (y + f * layers) * h, z + a];
  };
  const uv = (s: number, t: number): [number, number] => [tileU(id, s), tileV(t)];
  const step: [number, number, number] = [sx, 0, sz];
  const back: [number, number, number] = [-sx, 0, -sz];
  /** Whether the neighbor in direction d hides layers [0, f) of a face. */
  const hidden = (d: readonly [number, number, number], f: number): boolean => {
    // Inside one Duplo slope brick the stud columns join seamlessly.
    if (duplo && d[1] === 0 && samePiece(world, [x, y, z], [x + d[0], y, z + d[2]], 3)) return true;
    const top = Math.max(1, Math.ceil(f * layers - 1e-6));
    for (let l = 0; l < top; l++) {
      if (!hidesFace(world, x + d[0], y + d[1] + l, z + d[2], d, id)) return false;
    }
    return true;
  };
  if (!hidesFace(world, x, y - 1, z, [0, -1, 0], id)) {
    pushPolygon(
      geo,
      [at(0, 0, 0), at(1, 0, 0), at(1, 1, 0), at(0, 1, 0)],
      [uv(0, 0), uv(1, 0), uv(1, 1), uv(0, 1)],
      [0, -1, 0],
    );
  }
  if (!hidden(back, p.hi)) {
    pushPolygon(
      geo,
      [at(0, 0, 0), at(0, 1, 0), at(0, 1, p.hi), at(0, 0, p.hi)],
      [uv(0, 0), uv(1, 0), uv(1, p.hi), uv(0, p.hi)],
      back,
    );
  }
  if (p.lo > 0 && !hidden(step, p.lo)) {
    pushPolygon(
      geo,
      [at(1, 0, 0), at(1, 1, 0), at(1, 1, p.lo), at(1, 0, p.lo)],
      [uv(0, 0), uv(1, 0), uv(1, p.lo), uv(0, p.lo)],
      step,
    );
  }
  const peak = p.ridge ? 1 : p.hi;
  for (const v of [0, 1]) {
    const d: [number, number, number] = v === 0 ? [-across[0], 0, -across[2]] : across;
    if (hidden(d, peak)) continue;
    const pts = [at(0, v, 0), at(1, v, 0)];
    const uvs = [uv(0, 0), uv(1, 0)];
    if (p.lo > 0) {
      pts.push(at(1, v, p.lo));
      uvs.push(uv(1, p.lo));
    }
    if (p.ridge) {
      pts.push(at(0.5, v, 1));
      uvs.push(uv(0.5, 1));
    }
    pts.push(at(0, v, p.hi));
    uvs.push(uv(0, p.hi));
    pushPolygon(geo, pts, uvs, d);
  }
  const up: [number, number, number] = [0, 1, 0];
  // The top shows the seam only at the piece outline (REQ-029).
  const cell = [x, y, z] as const;
  const seam = (dx: number, dz: number): number =>
    samePiece(world, cell, [x + dx, y, z + dz], layers === 6 ? 3 : layers) ? UV_NO_SEAM : UV_INSET;
  const s0 = seam(-sx, -sz);
  const s1 = seam(sx, sz);
  const t0 = seam(-across[0], -across[2]);
  const t1 = seam(across[0], across[2]);
  const topUv = (s: number, t: number): [number, number] => [
    (materialOf(id) + s0 + s * (1 - s0 - s1)) / ATLAS_TILES,
    t0 + t * (1 - t0 - t1),
  ];
  if (p.ridge) {
    pushPolygon(
      geo,
      [at(0, 0, p.hi), at(0.5, 0, 1), at(0.5, 1, 1), at(0, 1, p.hi)],
      [topUv(0, 0), topUv(0.5, 0), topUv(0.5, 1), topUv(0, 1)],
      up,
    );
    pushPolygon(
      geo,
      [at(0.5, 0, 1), at(1, 0, p.lo), at(1, 1, p.lo), at(0.5, 1, 1)],
      [topUv(0.5, 0), topUv(1, 0), topUv(1, 1), topUv(0.5, 1)],
      up,
    );
  } else {
    pushPolygon(
      geo,
      [at(0, 0, p.hi), at(1, 0, p.lo), at(1, 1, p.lo), at(0, 1, p.hi)],
      [topUv(0, 0), topUv(1, 0), topUv(1, 1), topUv(0, 1)],
      up,
    );
  }
}

/** Highest x or z (exclusive) a chunk may cover: grid or surroundings. */
function chunkEnd(world: VoxelWorld, axis: 'x' | 'z'): number {
  if (world.outer) return world.outer.half;
  return axis === 'x' ? world.sizeX / 2 : world.sizeZ / 2;
}

/**
 * The stud on a cell's exposed top: a toy-brick stud on every cell, or a
 * big Duplo stud on every second cell of a Duplo brick (REQ-040).
 */
function studAt(geo: ChunkGeometry, id: number, shape: number, x: number, top: number, z: number): void {
  if (!(shape & DUPLO_BIT)) {
    pushStud(geo, id, x, top, z);
    return;
  }
  const c = unpackShape(shape);
  if (c.dx % DUPLO_PITCH !== 0 || c.dz % DUPLO_PITCH !== 0) return;
  pushStud(geo, id, x, top, z, DUPLO_PITCH);
}

/** Toy-brick studs per Duplo stud. */
const DUPLO_PITCH = 2;
/** Studs per Duplo cell, the length a Duplo slope brick falls over. */
const DUPLO_CELL = 4;

export function buildChunkGeometry(
  world: VoxelWorld,
  cx: number,
  cz: number,
  options: MeshOptions = {},
): ChunkGeometry {
  const h = options.voxelHeight ?? PLATE_HEIGHT;
  const n = options.platesPerBrick ?? PLATES_PER_BRICK;
  const studs = options.studs ?? false;
  const geo: ChunkGeometry = { positions: [], normals: [], uvs: [], indices: [] };
  const x0 = cx * CHUNK_SIZE - world.sizeX / 2;
  const z0 = cz * CHUNK_SIZE - world.sizeZ / 2;
  const x1 = Math.min(x0 + CHUNK_SIZE, chunkEnd(world, 'x'));
  const z1 = Math.min(z0 + CHUNK_SIZE, chunkEnd(world, 'z'));
  const [yFrom, yTo] = chunkLayerRange(world, cx, cz);
  for (let y = yFrom; y < yTo; y++) {
    for (let z = z0; z < z1; z++) {
      for (let x = x0; x < x1; x++) {
        const id = getBlock(world, x, y, z);
        if (!isSolid(id)) continue;
        const shape = getShape(world, x, y, z);
        if (isSlope(id)) {
          // Slope bricks are drawn whole from their lowest layer (REQ-041).
          const [from, to] = cellLayers(id, shape, y, n);
          if (y === from) pushSlope(geo, world, id, x, y, z, to - from + 1, h, (shape & DUPLO_BIT) !== 0);
          continue;
        }
        for (let fi = 0; fi < FACES.length; fi++) {
          const face = FACES[fi]!;
          const [nx, ny, nz] = face.normal;
          if (hidesFace(world, x + nx, y + ny, z + nz, face.normal)) continue;
          // Texture coordinates per edge: the seam border shows only where
          // the neighbor cell belongs to another piece (REQ-029), and a
          // brick's side spans its layers with one tile (REQ-028).
          const axes = FACE_AXES[fi]!;
          const [from, to] = cellLayers(id, shape, y, n);
          const span = to - from + 1;
          const offset = y - from;
          const cell = [x, y, z] as const;
          const edge = (axis: number, dir: number): number => {
            const other = [x, y, z];
            other[axis] = other[axis]! + dir;
            return samePiece(world, cell, other as [number, number, number], n)
              ? UV_NO_SEAM
              : UV_INSET;
          };
          const along = (axis: number, low: number, t: number): number => {
            if (axis === 1) {
              const v = (offset + t) / span;
              return v === 0 ? UV_INSET : v === 1 ? 1 - UV_INSET : v;
            }
            return t === 0 ? edge(axis, low) : 1 - edge(axis, -low);
          };
          pushQuad(
            geo,
            face.corners.map(
              ([ox, oy, oz]) => [x + ox, (y + oy) * h, z + oz] as const,
            ),
            [face.normal, face.normal, face.normal, face.normal],
            CORNER_UV.map(
              ([u, v]) =>
                [
                  (materialOf(id) + along(axes.uAxis, axes.uLow, u)) / ATLAS_TILES,
                  along(axes.vAxis, axes.vLow, v),
                ] as const,
            ),
          );
          if (studs && ny === 1 && hasStuds(id)) studAt(geo, id, shape, x, (y + 1) * h, z);
        }
      }
    }
  }
  return geo;
}

/**
 * Only the studs of a chunk: one on every solid cell whose top is exposed
 * (REQ-026), kept apart from the faces so the renderer can show them per
 * chunk by distance and quality (REQ-031).
 */
export function buildStudGeometry(
  world: VoxelWorld,
  cx: number,
  cz: number,
  options: MeshOptions = {},
): ChunkGeometry {
  const h = options.voxelHeight ?? PLATE_HEIGHT;
  const geo: ChunkGeometry = { positions: [], normals: [], uvs: [], indices: [] };
  const x0 = cx * CHUNK_SIZE - world.sizeX / 2;
  const z0 = cz * CHUNK_SIZE - world.sizeZ / 2;
  const x1 = Math.min(x0 + CHUNK_SIZE, chunkEnd(world, 'x'));
  const z1 = Math.min(z0 + CHUNK_SIZE, chunkEnd(world, 'z'));
  const [yFrom, yTo] = chunkLayerRange(world, cx, cz);
  for (let y = yFrom; y < yTo; y++) {
    for (let z = z0; z < z1; z++) {
      for (let x = x0; x < x1; x++) {
        const id = getBlock(world, x, y, z);
        if (!isSolid(id) || !hasStuds(id) || hidesFace(world, x, y + 1, z, [0, 1, 0])) continue;
        studAt(geo, id, getShape(world, x, y, z), x, (y + 1) * h, z);
      }
    }
  }
  return geo;
}
