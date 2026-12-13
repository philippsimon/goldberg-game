/**
 * Distance levels (REQ-037): far from the player the world is drawn as a
 * height field of coarse boxes, each covering `factor` x `factor` studs,
 * instead of individual pieces. Factor 2 gives "Duplo-size" blocks, 8
 * gives big boxes. Pure so it can be unit-tested.
 */

import { AIR, BLOCK_IDS, isSlope, isSolid, materialOf } from '../map/blocks.ts';
import { CHUNK_SIZE, getBlock, gridChunk, type VoxelWorld } from '../map/model.ts';
import { PLATE_HEIGHT } from '../map/scale.ts';
import { inTowerReach } from '../map/waterTower.ts';
import {
  ATLAS_TILES,
  FACES,
  pushQuad,
  tileU,
  tileV,
  type ChunkGeometry,
  UV_INSET,
  UV_NO_SEAM,
} from './chunkMesh.ts';

/**
 * Per column (grid x, z from the minimum corner): the first air layer
 * above the highest solid cell, the block on top, and the block a little
 * below the top that coarse box sides show (wall under a roof, earth
 * under grass). Stored per 16 x 16 chunk and only for chunks that hold
 * toy-brick data, so a large streamed map (REQ-047) costs memory only
 * where it is loaded.
 */
export class ColumnTops {
  private readonly chunks: Array<
    { top: Uint16Array; topId: Uint8Array; sideId: Uint8Array } | undefined
  >;
  readonly chunksX: number;

  constructor(
    readonly sizeX: number,
    readonly sizeZ: number,
  ) {
    this.chunksX = Math.ceil(sizeX / CHUNK_SIZE);
    this.chunks = new Array(this.chunksX * Math.ceil(sizeZ / CHUNK_SIZE));
  }

  private entry(gx: number, gz: number) {
    if (gx < 0 || gz < 0 || gx >= this.sizeX || gz >= this.sizeZ) return undefined;
    return this.chunks[Math.floor(gz / CHUNK_SIZE) * this.chunksX + Math.floor(gx / CHUNK_SIZE)];
  }

  private static column(gx: number, gz: number): number {
    return (gz % CHUNK_SIZE) * CHUNK_SIZE + (gx % CHUNK_SIZE);
  }

  /** Whether the column's chunk has tops (toy bricks, loaded). */
  has(gx: number, gz: number): boolean {
    return this.entry(gx, gz) !== undefined;
  }

  top(gx: number, gz: number): number {
    return this.entry(gx, gz)?.top[ColumnTops.column(gx, gz)] ?? 0;
  }

  topId(gx: number, gz: number): number {
    return this.entry(gx, gz)?.topId[ColumnTops.column(gx, gz)] ?? AIR;
  }

  sideId(gx: number, gz: number): number {
    return this.entry(gx, gz)?.sideId[ColumnTops.column(gx, gz)] ?? AIR;
  }

  /** Whether every column of the w x d rectangle at (gx, gz) has tops. */
  covers(gx: number, gz: number, w: number, d: number): boolean {
    if (gx < 0 || gz < 0 || gx + w > this.sizeX || gz + d > this.sizeZ) return false;
    for (let cz = Math.floor(gz / CHUNK_SIZE); cz * CHUNK_SIZE < gz + d; cz++) {
      for (let cx = Math.floor(gx / CHUNK_SIZE); cx * CHUNK_SIZE < gx + w; cx++) {
        if (!this.chunks[cz * this.chunksX + cx]) return false;
      }
    }
    return true;
  }

  /** Whether any column of the w x d rectangle at (gx, gz) has tops. */
  touches(gx: number, gz: number, w: number, d: number): boolean {
    for (let cz = Math.max(0, Math.floor(gz / CHUNK_SIZE)); cz * CHUNK_SIZE < Math.min(this.sizeZ, gz + d); cz++) {
      for (let cx = Math.max(0, Math.floor(gx / CHUNK_SIZE)); cx * CHUNK_SIZE < Math.min(this.sizeX, gx + w); cx++) {
        if (this.chunks[cz * this.chunksX + cx]) return true;
      }
    }
    return false;
  }

  /** Storage for one chunk's columns, created on first use. */
  ensure(cx: number, cz: number) {
    const k = cz * this.chunksX + cx;
    let e = this.chunks[k];
    if (!e) {
      const n = CHUNK_SIZE * CHUNK_SIZE;
      e = { top: new Uint16Array(n), topId: new Uint8Array(n), sideId: new Uint8Array(n) };
      this.chunks[k] = e;
    }
    return e;
  }

  /** Forget one chunk's columns (its data was dropped). */
  drop(cx: number, cz: number): void {
    this.chunks[cz * this.chunksX + cx] = undefined;
  }
}

/** Layers below a slope brick's top that are air under an overhang. */
const OVERHANG_GAP = 3;
/** Layers below the top whose block colours a coarse box side. */
const SIDE_DEPTH = 4;
/** Drops up to this many layers count as terrain steps, not walls. */
const TERRAIN_STEP = 9;
/** Skirt below the lowest neighbour at the map edge, in layers. */
const EDGE_SKIRT = 6;

/** Column tops of every toy-brick chunk the world holds now. */
export function createColumnTops(world: VoxelWorld): ColumnTops {
  const tops = new ColumnTops(world.sizeX, world.sizeZ);
  for (let cz = 0; cz < world.chunksZ; cz++) {
    for (let cx = 0; cx < world.chunksX; cx++) addChunkTops(tops, world, cx, cz);
  }
  return tops;
}

/** Compute the tops of one grid chunk, if the world holds its toy bricks. */
export function addChunkTops(tops: ColumnTops, world: VoxelWorld, cx: number, cz: number): void {
  if (!gridChunk(world, cx, cz)) return;
  tops.ensure(cx, cz);
  const x0 = cx * CHUNK_SIZE;
  const z0 = cz * CHUNK_SIZE;
  updateColumnTops(tops, world, x0, z0, x0 + CHUNK_SIZE - 1, z0 + CHUNK_SIZE - 1);
}

/** Recompute the columns in an inclusive grid rectangle. */
export function updateColumnTops(
  tops: ColumnTops,
  world: VoxelWorld,
  gx0: number,
  gz0: number,
  gx1: number,
  gz1: number,
): void {
  const hx = world.sizeX / 2;
  const hz = world.sizeZ / 2;
  for (let gz = Math.max(0, gz0); gz <= Math.min(world.sizeZ - 1, gz1); gz++) {
    for (let gx = Math.max(0, gx0); gx <= Math.min(world.sizeX - 1, gx1); gx++) {
      const cx = Math.floor(gx / CHUNK_SIZE);
      const cz = Math.floor(gz / CHUNK_SIZE);
      const chunk = gridChunk(world, cx, cz);
      if (!chunk || !tops.has(gx, gz)) continue;
      const entry = tops.ensure(cx, cz);
      const x = gx - hx;
      const z = gz - hz;
      let top = 0;
      // The water tower is drawn as a model from afar (REQ-079): its
      // columns show the ground under it.
      const tower = world.waterTower && inTowerReach(world.waterTower, x, z);
      const from = tower ? Math.min(chunk.base + chunk.layers, world.waterTower!.base) : chunk.base + chunk.layers;
      for (let y = from - 1; y >= 0; y--) {
        const id = getBlock(world, x, y, z);
        // A roof overhang (REQ-041) floats over air: a height field
        // cannot show it, so the column goes on below it.
        if (isSlope(id) && y >= OVERHANG_GAP && getBlock(world, x, y - OVERHANG_GAP, z) === AIR) {
          y -= OVERHANG_GAP - 1;
          continue;
        }
        // Fences (REQ-043) are see-through: from afar the ground shows.
        if (isSolid(id) && id !== BLOCK_IDS.fence) {
          top = y + 1;
          break;
        }
        if (y < chunk.base) break; // Below the window everything is fill.
      }
      const i = (gz - cz * CHUNK_SIZE) * CHUNK_SIZE + (gx - cx * CHUNK_SIZE);
      entry.top[i] = top;
      // Slope bricks (REQ-041) show as their material from afar.
      const topId = top > 0 ? materialOf(getBlock(world, x, top - 1, z)) : AIR;
      entry.topId[i] = topId;
      // Under a roof of slope bricks (REQ-041) the side is the wall below.
      let sy = Math.max(0, top - 1 - SIDE_DEPTH);
      // Roof bricks of the top's material count as roof too (REQ-042).
      const roofTop = topId === BLOCK_IDS.tile || topId === BLOCK_IDS.roof;
      const roofOf = (id: number) => isSlope(id) || (roofTop && materialOf(id) === topId);
      while (sy > 0 && roofOf(getBlock(world, x, sy, z))) sy--;
      const side = materialOf(getBlock(world, x, sy, z));
      entry.sideId[i] = isSolid(side) ? side : topId;
    }
  }
}

/** Coarse cell summary: highest and lowest column top, and materials. */
export interface Cell {
  max: number;
  min: number;
  topId: number;
  sideId: number;
}

/**
 * Anything coarse boxes can be built from: a map of `sizeX` x `sizeZ`
 * studs centred on the origin that summarises square cells. Surroundings
 * (REQ-038) combine the voxel world with Duplo tiles this way.
 */
export interface CoarseSource {
  sizeX: number;
  sizeZ: number;
  cell(gx: number, gz: number, factor: number): Cell | null;
  /**
   * Edges of a box that lie inside one piece and show no seam (REQ-040):
   * bit 1 low x, 2 high x, 4 low z, 8 high z. Without it every edge does.
   */
  joined?(gx: number, gz: number, factor: number): number;
  /**
   * The block a cell's side shows at plate layer y: the most common solid
   * material among its columns there, or AIR when it does not know.
   * Tall sides are split into bands with it, so walls, windows and roofs
   * keep their colours from afar.
   */
  side?(gx: number, gz: number, factor: number, y: number): number;
}

/** Coarse source of a voxel world's column tops. */
export function columnSource(tops: ColumnTops, world?: VoxelWorld): CoarseSource {
  return {
    sizeX: tops.sizeX,
    sizeZ: tops.sizeZ,
    cell: (gx, gz, factor) => coarseCell(tops, gx, gz, factor),
    ...(world ? { side: (gx: number, gz: number, factor: number, y: number) => cellSide(world, gx, gz, factor, y) } : {}),
  };
}

/**
 * The most common solid material at plate layer y among the columns of
 * the cell at grid (gx, gz), or AIR.
 */
export function cellSide(world: VoxelWorld, gx: number, gz: number, factor: number, y: number): number {
  const hx = world.sizeX / 2;
  const hz = world.sizeZ / 2;
  const counts = new Map<number, number>();
  let best = AIR;
  let bestN = 0;
  let solid = 0;
  const x1 = Math.min(world.sizeX, gx + factor);
  const z1 = Math.min(world.sizeZ, gz + factor);
  for (let z = gz; z < z1; z++) {
    for (let x = gx; x < x1; x++) {
      const id = getBlock(world, x - hx, y, z - hz);
      if (!isSolid(id)) continue;
      solid++;
      const m = materialOf(id);
      const n = (counts.get(m) ?? 0) + 1;
      counts.set(m, n);
      if (n > bestN) {
        bestN = n;
        best = m;
      }
    }
  }
  // Single windows (REQ-055) are too few to win a cell: where at least
  // one in six blocks is glass, every other cell along the wall shows a
  // window, so walls keep window rows from afar.
  const glass = counts.get(BLOCK_IDS.window) ?? 0;
  if (best !== BLOCK_IDS.window && glass > 0 && glass * 6 >= solid) {
    if ((Math.floor(gx / factor) + Math.floor(gz / factor)) % 2 === 0) return BLOCK_IDS.window;
  }
  return best;
}

/** Plate layers per side band of a coarse box: a Duplo brick, or two far away. */
function bandOf(factor: number): number {
  return factor <= 2 ? 6 : 12;
}

/** Summarise the columns of one coarse cell (grid corner gx, gz). */
export function coarseCell(
  tops: ColumnTops,
  gx: number,
  gz: number,
  factor: number,
): Cell | null {
  if (gx < 0 || gz < 0 || gx >= tops.sizeX || gz >= tops.sizeZ) return null;
  let max = -1;
  let maxX = gx;
  let maxZ = gz;
  let min = Infinity;
  let sideId = AIR;
  const x1 = Math.min(tops.sizeX, gx + factor);
  const z1 = Math.min(tops.sizeZ, gz + factor);
  for (let z = gz; z < z1; z++) {
    for (let x = gx; x < x1; x++) {
      // Columns not held (REQ-047: outside the region or not loaded).
      if (!tops.has(x, z)) continue;
      const t = tops.top(x, z);
      if (t > max) {
        max = t;
        maxX = x;
        maxZ = z;
        sideId = tops.sideId(x, z);
      }
      min = Math.min(min, t);
    }
  }
  if (max < 0) return null;
  const topIdAtMax = tops.topId(maxX, maxZ);
  // Top material: the most common block among columns within a brick of
  // the highest one, so roofs win on buildings and the main surface wins
  // on open ground.
  const counts = new Map<number, number>();
  for (let z = gz; z < z1; z++) {
    for (let x = gx; x < x1; x++) {
      if (!tops.has(x, z) || tops.top(x, z) < max - 3) continue;
      const id = tops.topId(x, z);
      counts.set(id, (counts.get(id) ?? 0) + 1);
      // Sides: a wall under the roof beats the roof itself, which a column
      // over a hollow inside reports (REQ-041).
      const side = tops.sideId(x, z);
      if (sideId === topIdAtMax && side !== id) sideId = side;
    }
  }
  let topId = AIR;
  let best = 0;
  for (const [id, n] of counts) {
    if (n > best) {
      best = n;
      topId = id;
    }
  }
  return { max, min, topId, sideId };
}

/**
 * Build coarse boxes for a square tile of the map (grid corner ox, oz,
 * `size` studs) with cells of `factor` studs. Cells for which `skip`
 * returns true are drawn by a finer level; sides facing them or the tile
 * border reach down to the lowest column there, so no gap opens at the
 * level boundary.
 */
export function buildCoarseGeometry(
  from: ColumnTops | CoarseSource,
  ox: number,
  oz: number,
  size: number,
  factor: number,
  skip: (gx: number, gz: number) => boolean = () => false,
): ChunkGeometry {
  const geo: ChunkGeometry = { positions: [], normals: [], uvs: [], indices: [] };
  const tops = 'cell' in from ? from : columnSource(from);
  const hx = tops.sizeX / 2;
  const hz = tops.sizeZ / 2;
  const n = Math.ceil(size / factor);
  const cells: Array<Cell | null> = [];
  // Cells of the tile plus a one-cell border.
  for (let j = -1; j <= n; j++) {
    for (let i = -1; i <= n; i++) {
      cells.push(tops.cell(ox + i * factor, oz + j * factor, factor));
    }
  }
  const cellAt = (i: number, j: number) => cells[(j + 1) * (n + 2) + (i + 1)] ?? null;
  const top = FACES[2]!;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const gx = ox + i * factor;
      const gz = oz + j * factor;
      const cell = cellAt(i, j);
      if (!cell || cell.max === 0 || skip(gx, gz)) continue;
      const w = Math.min(factor, tops.sizeX - gx);
      const d = Math.min(factor, tops.sizeZ - gz);
      const x0 = gx - hx;
      const z0 = gz - hz;
      const yTop = cell.max * PLATE_HEIGHT;
      const box = (corner: readonly number[], yLow: number): [number, number, number] => [
        x0 + corner[0]! * w,
        corner[1] === 1 ? yTop : yLow,
        z0 + corner[2]! * d,
      ];
      // Top: u runs along x, v along z; joined edges skip the seam border.
      const joined = tops.joined?.(gx, gz, factor) ?? 0;
      const u0 = joined & 1 ? UV_NO_SEAM : UV_INSET;
      const u1 = 1 - (joined & 2 ? UV_NO_SEAM : UV_INSET);
      const v0 = joined & 4 ? UV_NO_SEAM : UV_INSET;
      const v1 = 1 - (joined & 8 ? UV_NO_SEAM : UV_INSET);
      // Glass bricks (REQ-076) show as windows from afar: coarse boxes have
      // no inside to see through to.
      const su = (id: number, t: number) =>
        ((id === BLOCK_IDS.glass ? BLOCK_IDS.window : materialOf(id)) + t) / ATLAS_TILES;
      const tu = (t: number) => su(cell.topId, t);
      pushQuad(
        geo,
        top.corners.map((c) => box(c, yTop)),
        top.corners.map(() => top.normal),
        [
          [tu(u0), v0],
          [tu(u0), v1],
          [tu(u1), v1],
          [tu(u1), v0],
        ],
      );
      // Sides: +x, -x, +z, -z.
      // Each side's u runs along the other axis: the bits of the edges at
      // u = 0 and u = 1 (low/high x or z) decide its seams.
      for (const [face, di, dj, bit0, bit1] of [
        [FACES[0]!, 1, 0, 4, 8],
        [FACES[1]!, -1, 0, 8, 4],
        [FACES[4]!, 0, 1, 2, 1],
        [FACES[5]!, 0, -1, 1, 2],
      ] as const) {
        const ni = i + di;
        const nj = j + dj;
        const nb = cellAt(ni, nj);
        let low: number;
        if (!nb) {
          low = Math.max(0, cell.min - EDGE_SKIRT);
        } else {
          const outside = ni < 0 || nj < 0 || ni >= n || nj >= n;
          const finer = !outside && skip(ox + ni * factor, oz + nj * factor);
          low = outside || finer ? Math.min(nb.min, cell.min) : nb.max;
        }
        if (low >= cell.max) continue;
        // Low terrain steps keep the surface colour, so distant slopes do
        // not read as brown cliffs; tall drops (walls) show the side
        // blocks, in bands of their height where the source knows them.
        const runs: Array<[number, number, number]> = [];
        if (cell.max - low <= TERRAIN_STEP) {
          runs.push([low, cell.max, cell.topId]);
        } else if (!tops.side) {
          runs.push([low, cell.max, cell.sideId]);
        } else {
          const band = bandOf(factor);
          for (let a = low; a < cell.max; ) {
            const b = Math.min(cell.max, (Math.floor(a / band) + 1) * band);
            const found = tops.side(gx, gz, factor, Math.floor((a + b - 1) / 2));
            const id = found === AIR ? cell.sideId : found;
            const last = runs[runs.length - 1];
            if (last && last[2] === id) last[1] = b;
            else runs.push([a, b, id]);
            a = b;
          }
        }
        const uA = joined & bit0 ? UV_NO_SEAM : UV_INSET;
        const uB = 1 - (joined & bit1 ? UV_NO_SEAM : UV_INSET);
        for (const [a, b, sideId] of runs) {
          const v = Math.min(1, (b - a) / 6);
          const yA = a * PLATE_HEIGHT;
          const yB = b * PLATE_HEIGHT;
          pushQuad(
            geo,
            face.corners.map((c) => [x0 + c[0]! * w, c[1] === 1 ? yB : yA, z0 + c[2]! * d] as [number, number, number]),
            face.corners.map(() => face.normal),
            [
              [su(sideId, uA), tileV(0)],
              [su(sideId, uA), tileV(v)],
              [su(sideId, uB), tileV(v)],
              [su(sideId, uB), tileV(0)],
            ],
          );
        }
      }
    }
  }
  return geo;
}

/** A solid box of one block colour (tree crowns, REQ-039). */
export function pushBox(
  geo: ChunkGeometry,
  id: number,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
): void {
  for (const face of FACES) {
    pushQuad(
      geo,
      face.corners.map((c) => [
        c[0] ? x1 : x0,
        c[1] ? y1 : y0,
        c[2] ? z1 : z0,
      ]),
      face.corners.map(() => face.normal),
      [
        [tileU(id, 0), tileV(0)],
        [tileU(id, 0), tileV(1)],
        [tileU(id, 1), tileV(1)],
        [tileU(id, 1), tileV(0)],
      ],
    );
  }
}
