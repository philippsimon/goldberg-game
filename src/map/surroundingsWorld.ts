/**
 * The Duplo surroundings in the running game (REQ-038): the overview of
 * the whole area, and tiles loaded near the player and released far away.
 * Loading is injected, so this is testable without a browser.
 */

import { AIR, BLOCK_IDS } from './blocks.ts';
import {
  decodeTile,
  DUPLO_PLATES,
  DUPLO_STUDS,
  type Overview,
  OVERVIEW_STUDS,
  sideBlockOf,
  type SurroundingsMeta,
  type SurroundingsTile,
  TILE_CELLS,
  TILE_STUDS,
} from './surroundings.ts';

/** Highest top, lowest ground and blocks of a group of cells, plates. */
export interface OuterCell {
  max: number;
  min: number;
  topId: number;
  sideId: number;
}

/** Tiles loaded at once at most. */
const PARALLEL_LOADS = 4;

export class SurroundingsWorld {
  readonly halfStuds: number;
  readonly innerHalfStuds: number;
  /** Side of the whole map in studs. */
  readonly size: number;
  private readonly tiles = new Map<string, SurroundingsTile>();
  private readonly loading = new Set<string>();
  private readonly available: Set<string>;

  constructor(
    meta: SurroundingsMeta,
    private readonly overview: Overview,
    private readonly load: (i: number, j: number) => Promise<Uint8Array>,
  ) {
    this.halfStuds = meta.halfStuds;
    this.innerHalfStuds = meta.innerHalfStuds;
    this.size = 2 * meta.halfStuds;
    this.available = new Set(meta.tiles);
  }

  get loadedTiles(): number {
    return this.tiles.size;
  }

  /** Start loading tile (i, j) unless it is loaded, loading or empty. */
  request(i: number, j: number): void {
    const key = `${i},${j}`;
    if (!this.available.has(key) || this.tiles.has(key) || this.loading.has(key)) return;
    if (this.loading.size >= PARALLEL_LOADS) return;
    this.loading.add(key);
    this.load(i, j)
      .then((bytes) => this.tiles.set(key, decodeTile(bytes)))
      .catch(() => {
        // Retried on the next request.
      })
      .finally(() => this.loading.delete(key));
  }

  /**
   * Whether every tile under a grid rectangle (studs from the map's
   * minimum corner) is loaded; requests the missing ones.
   */
  ready(gx0: number, gz0: number, w: number, d: number): boolean {
    const last = Math.ceil(this.size / TILE_STUDS) - 1;
    const i0 = Math.max(0, Math.floor(gx0 / TILE_STUDS));
    const i1 = Math.min(last, Math.floor((gx0 + w - 1) / TILE_STUDS));
    const j0 = Math.max(0, Math.floor(gz0 / TILE_STUDS));
    const j1 = Math.min(last, Math.floor((gz0 + d - 1) / TILE_STUDS));
    let ok = true;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const key = `${i},${j}`;
        if (!this.available.has(key) || this.tiles.has(key)) continue;
        this.request(i, j);
        ok = false;
      }
    }
    return ok;
  }

  /**
   * Floor (first air layer the player can stand in) of the Duplo cell
   * holding world column (x, z), or null while its tile is not loaded or
   * outside the map.
   */
  topAt(x: number, z: number): number | null {
    const gx = x + this.halfStuds;
    const gz = z + this.halfStuds;
    if (gx < 0 || gz < 0 || gx >= this.size || gz >= this.size) return null;
    const i = Math.floor(gx / TILE_STUDS);
    const j = Math.floor(gz / TILE_STUDS);
    const tile = this.tiles.get(`${i},${j}`);
    if (!tile) {
      this.request(i, j);
      return null;
    }
    const cx = Math.floor((gx - i * TILE_STUDS) / DUPLO_STUDS);
    const cz = Math.floor((gz - j * TILE_STUDS) / DUPLO_STUDS);
    const c = cz * TILE_CELLS + cx;
    // Water is one Duplo brick deep and can be walked into (REQ-039).
    return tile.top[c]! - (tile.topId[c] === BLOCK_IDS.water ? DUPLO_PLATES : 0);
  }

  /** Whether the Duplo cell at world column (x, z) is loaded water. */
  waterAt(x: number, z: number): boolean {
    return this.cellAt(x + this.halfStuds, z + this.halfStuds)?.topId === BLOCK_IDS.water;
  }

  /** Top and top block of the Duplo cell at map grid (gx, gz), if loaded. */
  cellAt(gx: number, gz: number): { top: number; topId: number } | null {
    if (gx < 0 || gz < 0 || gx >= this.size || gz >= this.size) return null;
    const i = Math.floor(gx / TILE_STUDS);
    const j = Math.floor(gz / TILE_STUDS);
    const tile = this.tiles.get(`${i},${j}`);
    if (!tile) return null;
    const c =
      Math.floor((gz - j * TILE_STUDS) / DUPLO_STUDS) * TILE_CELLS +
      Math.floor((gx - i * TILE_STUDS) / DUPLO_STUDS);
    const topId = tile.topId[c]!;
    return topId === AIR ? null : { top: tile.top[c]!, topId };
  }

  /**
   * Summary of the Duplo cells in a square of `factor` studs (grid corner
   * gx, gz), leaving out the toy-brick area; null if it holds none or its
   * tile is not loaded. Squares of the overview size come from the
   * overview, so the far view needs no tiles.
   */
  cell(gx: number, gz: number, factor: number): OuterCell | null {
    if (factor >= OVERVIEW_STUDS && gx % OVERVIEW_STUDS === 0 && gz % OVERVIEW_STUDS === 0) {
      return this.overviewCell(gx, gz, factor);
    }
    let max = -Infinity;
    let min = Infinity;
    const tops: number[] = [];
    const ids: number[] = [];
    const x1 = Math.min(this.size, gx + factor);
    const z1 = Math.min(this.size, gz + factor);
    for (let z = gz; z < z1; z += DUPLO_STUDS) {
      for (let x = gx; x < x1; x += DUPLO_STUDS) {
        const i = Math.floor(x / TILE_STUDS);
        const j = Math.floor(z / TILE_STUDS);
        const tile = this.tiles.get(`${i},${j}`);
        if (!tile) continue;
        const c =
          Math.floor((z - j * TILE_STUDS) / DUPLO_STUDS) * TILE_CELLS +
          Math.floor((x - i * TILE_STUDS) / DUPLO_STUDS);
        const id = tile.topId[c]!;
        if (id === AIR) continue;
        const top = tile.top[c]!;
        tops.push(top);
        ids.push(id);
        max = Math.max(max, top);
        min = Math.min(min, tile.ground[c]!);
      }
    }
    if (max === -Infinity) return null;
    // Top block: the most common among cells within a Duplo brick of the
    // highest, so roofs win on buildings and the surface on open ground.
    const counts = new Map<number, number>();
    let topId = AIR;
    let best = 0;
    for (let k = 0; k < ids.length; k++) {
      if (tops[k]! < max - DUPLO_PLATES) continue;
      const n = (counts.get(ids[k]!) ?? 0) + 1;
      counts.set(ids[k]!, n);
      if (n > best) {
        best = n;
        topId = ids[k]!;
      }
    }
    return { max, min, topId, sideId: sideBlockOf(topId) };
  }

  private overviewCell(gx: number, gz: number, factor: number): OuterCell | null {
    const ov = this.overview;
    const per = factor / OVERVIEW_STUDS;
    let best: OuterCell | null = null;
    for (let bz = gz / OVERVIEW_STUDS; bz < gz / OVERVIEW_STUDS + per && bz < ov.size; bz++) {
      for (let bx = gx / OVERVIEW_STUDS; bx < gx / OVERVIEW_STUDS + per && bx < ov.size; bx++) {
        const o = bz * ov.size + bx;
        const id = ov.topId[o]!;
        if (id === AIR) continue;
        if (!best) {
          best = { max: ov.max[o]!, min: ov.min[o]!, topId: id, sideId: sideBlockOf(id) };
          continue;
        }
        if (ov.max[o]! > best.max) {
          best.max = ov.max[o]!;
          best.topId = id;
          best.sideId = sideBlockOf(id);
        }
        best.min = Math.min(best.min, ov.min[o]!);
      }
    }
    return best;
  }

  /** Release tiles farther than `keep` studs from world point (x, z). */
  evict(x: number, z: number, keep: number): void {
    for (const key of [...this.tiles.keys()]) {
      const [i, j] = key.split(',').map(Number) as [number, number];
      const x0 = i * TILE_STUDS - this.halfStuds;
      const z0 = j * TILE_STUDS - this.halfStuds;
      const dx = Math.max(x0 - x, 0, x - (x0 + TILE_STUDS));
      const dz = Math.max(z0 - z, 0, z - (z0 + TILE_STUDS));
      if (Math.hypot(dx, dz) > keep) this.tiles.delete(key);
    }
  }
}
