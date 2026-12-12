/**
 * The Duplo surroundings in the running game (REQ-038): the overview of
 * the whole area, and tiles loaded near the player and released far away.
 * Loading is injected, so this is testable without a browser.
 */

import { frameStats } from '../render/frameStats.ts';
import { AIR, BLOCK_IDS } from './blocks.ts';
import {
  decodeTile,
  DUPLO_PLATES,
  DUPLO_STUDS,
  duploPartner,
  type Overview,
  OVERVIEW_STUDS,
  type PlantHeights,
  plantHeights,
  sideBlockOf,
  type SurroundingsMeta,
  type SurroundingsTile,
  TILE_CELLS,
  type TilePlant,
  TILE_STUDS,
} from './surroundings.ts';

/** Highest top, lowest ground and blocks of a group of cells, plates. */
export interface OuterCell {
  max: number;
  min: number;
  topId: number;
  sideId: number;
}

/** Coarse cells at least this wide (studs) show tree crowns as canopy. */
export const CANOPY_FACTOR = 8;

/** Tiles loaded at once at most. */
const PARALLEL_LOADS = 4;

export class SurroundingsWorld {
  readonly halfStuds: number;
  readonly innerHalfStuds: number;
  /** Side of the whole map in studs. */
  readonly size: number;
  private readonly tiles = new Map<string, SurroundingsTile>();
  private readonly plants = new Map<string, PlantHeights>();
  /** Duplo cells changed by the player (REQ-040), by map cell index. */
  private readonly changed = new Map<number, { top: number; topId: number }>();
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
      .then((bytes) => {
        const t0 = performance.now();
        const tile = decodeTile(bytes);
        this.plants.set(key, plantHeights(tile));
        this.tiles.set(key, tile);
        // Counted for the debug display (REQ-032).
        frameStats.add('duploTile', performance.now() - t0);
      })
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
    // Water is one Duplo brick deep and can be walked into (REQ-039);
    // trunks block, bushes are walked through (REQ-048).
    const floor = tile.top[c]! - (tile.topId[c] === BLOCK_IDS.water ? DUPLO_PLATES : 0);
    const plants = this.plants.get(`${i},${j}`)!;
    return plants.solidId[c] === BLOCK_IDS.leaves ? floor : Math.max(floor, plants.solid[c]!);
  }

  /**
   * Everything the voxel chunks need of one Duplo cell at map grid
   * (gx, gz) (REQ-040), or null while its tile is not loaded; `topId` is
   * AIR inside the toy-brick area.
   */
  columnAt(gx: number, gz: number): {
    ground: number;
    top: number;
    topId: number;
    solid: number;
    solidId: number;
  } | null {
    if (gx < 0 || gz < 0 || gx >= this.size || gz >= this.size) return null;
    const i = Math.floor(gx / TILE_STUDS);
    const j = Math.floor(gz / TILE_STUDS);
    const tile = this.tiles.get(`${i},${j}`);
    if (!tile) return null;
    const c =
      Math.floor((gz - j * TILE_STUDS) / DUPLO_STUDS) * TILE_CELLS +
      Math.floor((gx - i * TILE_STUDS) / DUPLO_STUDS);
    const plants = this.plants.get(`${i},${j}`)!;
    return {
      ground: tile.ground[c]!,
      top: tile.top[c]!,
      topId: tile.topId[c]!,
      solid: plants.solid[c]!,
      solidId: plants.solidId[c]!,
    };
  }

  /**
   * A Duplo cell the player changed (REQ-040): its new top and top block
   * at map grid (gx, gz), used by the far view instead of the tile.
   */
  setCell(gx: number, gz: number, top: number, topId: number): void {
    this.changed.set(this.cellIndex(gx, gz), { top, topId });
  }

  private cellIndex(gx: number, gz: number): number {
    const per = this.size / DUPLO_STUDS;
    return Math.floor(gz / DUPLO_STUDS) * per + Math.floor(gx / DUPLO_STUDS);
  }

  /** Highest top in the overview, plates. */
  maxTop(): number {
    let max = 0;
    for (const v of this.overview.max) max = Math.max(max, v);
    return max;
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
    if (topId === AIR) return null;
    if (this.changed.size > 0) {
      const changed = this.changed.get(this.cellIndex(gx, gz));
      if (changed) return changed.topId === AIR ? null : changed;
    }
    const plants = this.plants.get(`${i},${j}`)!;
    if (plants.solid[c]! > tile.top[c]!) return { top: plants.solid[c]!, topId: plants.solidId[c]! };
    return { top: tile.top[c]!, topId };
  }

  /**
   * Edges of a coarse box (`factor` studs, at most one Duplo cell) that
   * lie inside one Duplo brick and so show no seam (REQ-040): bit 1 the
   * low-x edge, 2 high x, 4 low z, 8 high z.
   */
  joined(gx: number, gz: number, factor: number): number {
    if (factor > DUPLO_STUDS) return 0;
    const own = this.cellAt(gx, gz);
    if (!own) return 0;
    const cx = Math.floor(gx / DUPLO_STUDS);
    const cz = Math.floor(gz / DUPLO_STUDS);
    const [px, pz] = duploPartner(cx, cz, own.top / DUPLO_PLATES - 1);
    const partner = this.cellAt(px * DUPLO_STUDS, pz * DUPLO_STUDS);
    const paired = partner !== null && partner.top === own.top && partner.topId === own.topId;
    let bits = 0;
    const edges: Array<[number, number, number, number]> = [
      [1, gx, -1, 0],
      [2, gx + factor, 1, 0],
      [4, gz, 0, -1],
      [8, gz + factor, 0, 1],
    ];
    for (const [bit, at, dx, dz] of edges) {
      if (at % DUPLO_STUDS !== 0) bits |= bit;
      else if (paired && cx + dx === px && cz + dz === pz) bits |= bit;
    }
    return bits;
  }

  /**
   * Trees in a map grid square (REQ-039): trunk position (map grid studs
   * of the cell corner), ground and kind, for drawing their crowns.
   */
  treesIn(gx0: number, gz0: number, size: number): Array<{ gx: number; gz: number; ground: number; plant: TilePlant }> {
    const out: Array<{ gx: number; gz: number; ground: number; plant: TilePlant }> = [];
    const last = Math.ceil(this.size / TILE_STUDS) - 1;
    for (let j = Math.max(0, Math.floor(gz0 / TILE_STUDS)); j <= Math.min(last, Math.floor((gz0 + size - 1) / TILE_STUDS)); j++) {
      for (let i = Math.max(0, Math.floor(gx0 / TILE_STUDS)); i <= Math.min(last, Math.floor((gx0 + size - 1) / TILE_STUDS)); i++) {
        const tile = this.tiles.get(`${i},${j}`);
        if (!tile) continue;
        for (const p of tile.plants) {
          if (p.kind === 'bush') continue;
          const gx = i * TILE_STUDS + p.cx * DUPLO_STUDS;
          const gz = j * TILE_STUDS + p.cz * DUPLO_STUDS;
          if (gx < gx0 || gz < gz0 || gx >= gx0 + size || gz >= gz0 + size) continue;
          out.push({ gx, gz, ground: tile.top[p.cz * TILE_CELLS + p.cx]!, plant: p });
        }
      }
    }
    return out;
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
        let id = tile.topId[c]!;
        if (id === AIR) continue;
        let top = tile.top[c]!;
        // Trunks and bushes stand in the heightfield; crowns join it only
        // farther away, where trees are not drawn one by one (REQ-039).
        const plants = this.plants.get(`${i},${j}`)!;
        if (plants.solid[c]! > top) {
          top = plants.solid[c]!;
          id = plants.solidId[c]!;
        }
        if (factor >= CANOPY_FACTOR && plants.canopy[c]! > top) {
          top = plants.canopy[c]!;
          id = BLOCK_IDS.leaves;
        }
        if (this.changed.size > 0) {
          const changed = this.changed.get(this.cellIndex(x, z));
          if (changed) {
            if (changed.topId === AIR) continue;
            top = changed.top;
            id = changed.topId;
          }
        }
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
      if (Math.hypot(dx, dz) > keep) {
        this.tiles.delete(key);
        this.plants.delete(key);
      }
    }
  }
}
