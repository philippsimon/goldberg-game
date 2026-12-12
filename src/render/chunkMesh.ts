/**
 * Chunk mesh geometry (REQ-025): the world is split into CHUNK_SIZE x
 * CHUNK_SIZE block columns; each chunk becomes one mesh containing only
 * faces that border a non-solid cell. Pure so it can be unit-tested and
 * rebuilt cheaply when a block changes.
 */

import { BLOCK_NAMES, hasStuds, isSolid } from '../map/blocks.ts';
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
 */
export function hidesFace(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
): boolean {
  if (y >= world.height) return false;
  if (world.outer) {
    const h = world.outer.half;
    if (y < 0 || x < -h || x >= h || z < -h || z >= h) return true;
    return isSolid(getBlock(world, x, y, z));
  }
  const hx = world.sizeX / 2;
  const hz = world.sizeZ / 2;
  if (y < 0 || x < -hx || x >= hx || z < -hz || z >= hz) return true;
  return isSolid(getBlock(world, x, y, z));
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
  return (id + UV_INSET + u * (1 - 2 * UV_INSET)) / ATLAS_TILES;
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
        for (let fi = 0; fi < FACES.length; fi++) {
          const face = FACES[fi]!;
          const [nx, ny, nz] = face.normal;
          if (hidesFace(world, x + nx, y + ny, z + nz)) continue;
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
                  (id + along(axes.uAxis, axes.uLow, u)) / ATLAS_TILES,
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
        if (!isSolid(id) || !hasStuds(id) || hidesFace(world, x, y + 1, z)) continue;
        studAt(geo, id, getShape(world, x, y, z), x, (y + 1) * h, z);
      }
    }
  }
  return geo;
}
