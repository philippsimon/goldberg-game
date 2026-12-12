/**
 * Chunk mesh geometry (REQ-025): the world is split into CHUNK_SIZE x
 * CHUNK_SIZE block columns; each chunk becomes one mesh containing only
 * faces that border a non-solid cell. Pure so it can be unit-tested and
 * rebuilt cheaply when a block changes.
 */

import { BLOCK_NAMES, isSolid } from '../map/blocks.ts';
import { getBlock, type VoxelWorld } from '../map/model.ts';

export const CHUNK_SIZE = 16;

/** One atlas tile per block id, laid out left to right. */
export const ATLAS_TILES = BLOCK_NAMES.length;

export interface ChunkGeometry {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

interface Face {
  normal: [number, number, number];
  corners: Array<[number, number, number]>;
}

// Corners per face, counter-clockwise seen from outside; the index order
// below reverses them because Babylon treats clockwise as front-facing
// (verified visually in the browser).
const FACES: readonly Face[] = [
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

const CORNER_UV: ReadonlyArray<[number, number]> = [
  [0, 0],
  [0, 1],
  [1, 1],
  [1, 0],
];

/** Half a texel inset keeps nearest sampling from bleeding across tiles. */
const UV_INSET = 0.5 / 16;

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
  const count = chunkCount(world);
  for (const [dx, dz] of [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const c = chunkOf(world, x + dx, z + dz);
    if (c.cx < 0 || c.cz < 0 || c.cx >= count.cx || c.cz >= count.cz) continue;
    result.set(`${c.cx},${c.cz}`, c);
  }
  return [...result.values()];
}

export function buildChunkGeometry(
  world: VoxelWorld,
  cx: number,
  cz: number,
): ChunkGeometry {
  const geo: ChunkGeometry = { positions: [], normals: [], uvs: [], indices: [] };
  const x0 = cx * CHUNK_SIZE - world.sizeX / 2;
  const z0 = cz * CHUNK_SIZE - world.sizeZ / 2;
  const x1 = Math.min(x0 + CHUNK_SIZE, world.sizeX / 2);
  const z1 = Math.min(z0 + CHUNK_SIZE, world.sizeZ / 2);
  for (let y = 0; y < world.height; y++) {
    for (let z = z0; z < z1; z++) {
      for (let x = x0; x < x1; x++) {
        const id = getBlock(world, x, y, z);
        if (!isSolid(id)) continue;
        for (const face of FACES) {
          const [nx, ny, nz] = face.normal;
          if (hidesFace(world, x + nx, y + ny, z + nz)) continue;
          const base = geo.positions.length / 3;
          for (let i = 0; i < 4; i++) {
            const [ox, oy, oz] = face.corners[i]!;
            const [u, v] = CORNER_UV[i]!;
            geo.positions.push(x + ox, y + oy, z + oz);
            geo.normals.push(nx, ny, nz);
            const iu = u === 0 ? UV_INSET : 1 - UV_INSET;
            const iv = v === 0 ? UV_INSET : 1 - UV_INSET;
            geo.uvs.push((id + iu) / ATLAS_TILES, iv);
          }
          geo.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
        }
      }
    }
  }
  return geo;
}
