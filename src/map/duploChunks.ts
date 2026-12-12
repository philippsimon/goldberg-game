/**
 * Voxel chunks of the Duplo surroundings near the player (REQ-040). The
 * Duplo cells of the loaded tiles are turned into the same chunks as the
 * toy-brick area, made of 2 x 2 and 2 x 4 Duplo bricks, so breaking,
 * placing, collision and toy bricks on Duplo work with one engine.
 * Changed chunks are kept; untouched ones are dropped far away and built
 * again when needed.
 */

import { AIR, BLOCK_IDS, isSlope, materialOf } from './blocks.ts';
import {
  type Chunk,
  CHUNK_SIZE,
  getBlock,
  inGrid,
  type OuterChunks,
  type VoxelWorld,
} from './model.ts';
import { packShape } from './pieces.ts';
import { slopeOf } from './slopes.ts';
import {
  DUPLO_PLATES,
  DUPLO_SLOPE_LAYERS,
  DUPLO_STUDS,
  duploPartner,
  duploTreeLevels,
} from './surroundings.ts';
import type { SurroundingsWorld } from './surroundingsWorld.ts';

const AREA = CHUNK_SIZE * CHUNK_SIZE;
/** Duplo cells per chunk edge. */
const CELLS = CHUNK_SIZE / DUPLO_STUDS;
/** Duplo layers stored below the lowest ground of a chunk. */
const DEPTH_LAYERS = 2;

/** One Duplo cell column of a chunk, as the generator sees it. */
interface Column {
  ground: number;
  top: number;
  topId: number;
  solid: number;
  solidId: number;
  /** Leaves of tree crowns over this cell: [from, to) plates. */
  crown: Array<[number, number]>;
}

/** Block of a Duplo cell column at Duplo layer `layer` (REQ-040). */
export function columnBlock(col: Column, layer: number): number {
  const y = layer * DUPLO_PLATES;
  const { ground, top, topId } = col;
  if (topId === AIR) return AIR;
  if (y < ground - DUPLO_PLATES) return BLOCK_IDS.earth;
  const building = topId === BLOCK_IDS.roof || isSlope(topId);
  if (y < ground) return building ? BLOCK_IDS.paved : topId;
  // Buildings: walls under a flat roof brick or a Duplo slope brick
  // (REQ-041), which fills the top two layers.
  if (building && y < top) {
    const layers = isSlope(topId) ? DUPLO_SLOPE_LAYERS : 1;
    return y < top - layers * DUPLO_PLATES ? BLOCK_IDS.wall : topId;
  }
  const floor = Math.max(ground, top);
  if (y >= floor && y < col.solid) return col.solidId;
  for (const [from, to] of col.crown) if (y >= from && y < to) return BLOCK_IDS.leaves;
  return AIR;
}

export class DuploChunks implements OuterChunks {
  readonly half: number;
  private readonly chunks = new Map<string, Chunk>();
  private readonly kept = new Set<string>();

  constructor(
    private readonly sur: SurroundingsWorld,
    /** Half the side of the toy-brick grid, studs. */
    private readonly innerHalf: number,
  ) {
    this.half = sur.halfStuds;
  }

  get size(): number {
    return this.chunks.size;
  }

  chunk(cx: number, cz: number): Chunk | undefined {
    const key = `${cx},${cz}`;
    const have = this.chunks.get(key);
    if (have) return have;
    const x0 = cx * CHUNK_SIZE - this.innerHalf;
    const z0 = cz * CHUNK_SIZE - this.innerHalf;
    if (x0 < -this.half || z0 < -this.half || x0 >= this.half || z0 >= this.half) return undefined;
    const chunk = this.build(x0, z0);
    if (chunk) this.chunks.set(key, chunk);
    return chunk;
  }

  /**
   * After a change in columns x0..x1, z0..z1 (inclusive): keep the chunks
   * touched and give the Duplo cells there their new tops, so the change
   * shows from afar (REQ-040). Grid columns are ignored.
   */
  edited(world: VoxelWorld, x0: number, z0: number, x1: number, z1: number): void {
    const S = DUPLO_STUDS;
    for (let cz = Math.floor(z0 / S) * S; cz <= z1; cz += S) {
      for (let cx = Math.floor(x0 / S) * S; cx <= x1; cx += S) {
        if (inGrid(world, cx, cz)) continue;
        const key = `${Math.floor((cx + this.innerHalf) / CHUNK_SIZE)},${Math.floor((cz + this.innerHalf) / CHUNK_SIZE)}`;
        const chunk = this.chunks.get(key);
        if (!chunk) continue;
        this.kept.add(key);
        // Highest solid cell among the cell's columns.
        let top = 0;
        let topId = AIR;
        for (let z = cz; z < cz + S; z++) {
          for (let x = cx; x < cx + S; x++) {
            for (let y = chunk.base + chunk.layers - 1; y >= top; y--) {
              const id = getBlock(world, x, y, z);
              if (id === AIR) continue;
              top = y + 1;
              topId = id;
              break;
            }
          }
        }
        this.sur.setCell(cx + this.half, cz + this.half, top, topId);
      }
    }
  }

  /** Drop untouched chunks farther than `keep` studs from (x, z). */
  evict(x: number, z: number, keep: number): void {
    for (const key of [...this.chunks.keys()]) {
      if (this.kept.has(key)) continue;
      const [cx, cz] = key.split(',').map(Number) as [number, number];
      const x0 = cx * CHUNK_SIZE - this.innerHalf;
      const z0 = cz * CHUNK_SIZE - this.innerHalf;
      const dx = Math.max(x0 - x, 0, x - (x0 + CHUNK_SIZE));
      const dz = Math.max(z0 - z, 0, z - (z0 + CHUNK_SIZE));
      if (Math.hypot(dx, dz) > keep) this.chunks.delete(key);
    }
  }

  /** Build the chunk with minimum corner (x0, z0), if its tiles are loaded. */
  private build(x0: number, z0: number): Chunk | undefined {
    const sur = this.sur;
    const gx0 = x0 + this.half;
    const gz0 = z0 + this.half;
    // Crowns reach one cell beyond their trunk.
    if (!sur.ready(gx0 - DUPLO_STUDS, gz0 - DUPLO_STUDS, CHUNK_SIZE + 2 * DUPLO_STUDS, CHUNK_SIZE + 2 * DUPLO_STUDS)) {
      return undefined;
    }
    const cols: Column[] = [];
    for (let j = 0; j < CELLS; j++) {
      for (let i = 0; i < CELLS; i++) {
        const c = sur.columnAt(gx0 + i * DUPLO_STUDS, gz0 + j * DUPLO_STUDS);
        if (!c) return undefined;
        cols.push({ ...c, crown: [] });
      }
    }
    for (const t of sur.treesIn(gx0 - DUPLO_STUDS, gz0 - DUPLO_STUDS, CHUNK_SIZE + 2 * DUPLO_STUDS)) {
      const ti = (t.gx - gx0) / DUPLO_STUDS;
      const tj = (t.gz - gz0) / DUPLO_STUDS;
      const { crownBottom, crownTop } = duploTreeLevels(t.plant, t.ground);
      const conifer = t.plant.kind === 'conifer';
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const i = ti + di;
          const j = tj + dj;
          if (i < 0 || j < 0 || i >= CELLS || j >= CELLS) continue;
          const tip = di === 0 && dj === 0;
          const to = conifer && !tip ? crownTop - DUPLO_PLATES : crownTop;
          cols[j * CELLS + i]!.crown.push([crownBottom, to]);
        }
      }
    }
    return duploChunk(cols, x0, z0, gx0 / DUPLO_STUDS, gz0 / DUPLO_STUDS);
  }
}

/**
 * The toy-brick cell at stud (sx, sz) of a Duplo slope brick 2 x 2 x 2
 * (REQ-041, part 70676) in its upper or lower layer: the uphill half is
 * plain brick (with the Duplo studs on top), the downhill half falls two
 * layers over two studs, drawn as 45° slope cells of one layer each.
 */
function duploSlopeCell(id: number, sx: number, sz: number, upper: boolean): number {
  const c = slopeOf(id)!;
  const along = c.dir < 2 ? sx : sz;
  const k = c.dir === 0 || c.dir === 2 ? along : DUPLO_STUDS - 1 - along;
  const plain = materialOf(id);
  if (upper) return k < 2 ? plain : k === 2 ? id : AIR;
  return k < 3 ? plain : id;
}

/**
 * A chunk of Duplo bricks from its 4 x 4 cell columns (row-major), with
 * minimum corner (x0, z0) and map cell coordinates (mx, mz) of its first
 * cell, which decide how cells join into 2 x 4 bricks.
 */
export function duploChunk(cols: readonly Column[], x0: number, z0: number, mx: number, mz: number): Chunk {
  let lowGround = Infinity;
  let high = 0;
  for (const c of cols) {
    lowGround = Math.min(lowGround, c.ground);
    high = Math.max(high, c.ground, c.top, c.solid, ...c.crown.map((r) => r[1]));
  }
  const base = Math.max(0, lowGround - DEPTH_LAYERS * DUPLO_PLATES);
  const layers = high - base;
  const data = new Uint8Array(layers * AREA);
  const shape = new Uint16Array(layers * AREA);
  for (let L = base / DUPLO_PLATES; L * DUPLO_PLATES < high; L++) {
    for (let j = 0; j < CELLS; j++) {
      for (let i = 0; i < CELLS; i++) {
        const id = columnBlock(cols[j * CELLS + i]!, L);
        if (id === AIR) continue;
        // Join with the partner cell into a 2 x 4 brick if it matches.
        const [px, pz] = duploPartner(mx + i, mz + j, L);
        const pi = px - mx;
        const pj = pz - mz;
        // Duplo slope bricks (REQ-041) stay single bricks.
        const slope = slopeOf(id);
        const upper = L * DUPLO_PLATES >= cols[j * CELLS + i]!.top - DUPLO_PLATES;
        const joined =
          !slope &&
          pi >= 0 &&
          pj >= 0 &&
          pi < CELLS &&
          pj < CELLS &&
          columnBlock(cols[pj * CELLS + pi]!, L) === id;
        const oi = joined ? Math.min(i, pi) : i;
        const oj = joined ? Math.min(j, pj) : j;
        const w = joined && pi !== i ? 2 * DUPLO_STUDS : DUPLO_STUDS;
        const d = joined && pj !== j ? 2 * DUPLO_STUDS : DUPLO_STUDS;
        for (let p = 0; p < DUPLO_PLATES; p++) {
          const layer = L * DUPLO_PLATES + p - base;
          for (let sz = 0; sz < DUPLO_STUDS; sz++) {
            for (let sx = 0; sx < DUPLO_STUDS; sx++) {
              const lx = i * DUPLO_STUDS + sx;
              const lz = j * DUPLO_STUDS + sz;
              const k = layer * AREA + lz * CHUNK_SIZE + lx;
              const cell = slope ? duploSlopeCell(id, sx, sz, upper) : id;
              if (cell === AIR) continue;
              data[k] = cell;
              shape[k] = packShape(w, d, lx - oi * DUPLO_STUDS, lz - oj * DUPLO_STUDS, true);
            }
          }
        }
      }
    }
  }
  return {
    base,
    layers,
    fill: BLOCK_IDS.earth,
    data,
    shape,
    tiled: true,
    duploOrigin: [x0, z0],
  };
}

