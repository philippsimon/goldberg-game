/**
 * Trees and bushes (REQ-039). OpenStreetMap maps single trees and tree
 * rows, and areas such as forests, parks, orchards and scrub; inside
 * areas the plants are placed on a jittered grid, deterministically, so
 * they are an approximation and not a survey. Shared by the toy-brick
 * area and the Duplo surroundings. Pure so it can be unit-tested.
 */

import type { FeatureKind } from './area.ts';

/** Vegetation class of a grid cell (0: none). */
export const VEG = { none: 0, forest: 1, park: 2, orchard: 3, scrub: 4, garden: 6 } as const;

/** Vegetation class each area kind gives to the cells it covers. */
export const KIND_VEG: Partial<Record<FeatureKind, number>> = {
  forest: VEG.forest,
  park: VEG.park,
  orchard: VEG.orchard,
  scrub: VEG.scrub,
  allotments: VEG.garden,
};

/** Class 5 marks needle-leaved forest (conifers). */
export const VEG_CONIFER_FOREST = 5;

interface Planting {
  /** Metres between plants. */
  spacing: number;
  /** Share of grid sites that get a plant. */
  density: number;
  /** Whether sites move randomly within their grid square. */
  jitter: boolean;
  plant: 'tree' | 'bush';
}

/** Proposed planting per class (REQ-039). */
const PLANTING: Record<number, Planting> = {
  [VEG.forest]: { spacing: 4.5, density: 0.85, jitter: true, plant: 'tree' },
  [VEG_CONIFER_FOREST]: { spacing: 4, density: 0.9, jitter: true, plant: 'tree' },
  [VEG.park]: { spacing: 12, density: 0.35, jitter: true, plant: 'tree' },
  [VEG.orchard]: { spacing: 8, density: 0.9, jitter: false, plant: 'tree' },
  [VEG.scrub]: { spacing: 2.5, density: 0.6, jitter: true, plant: 'bush' },
  // Allotment gardens: beds with a few bushes.
  [VEG.garden]: { spacing: 6, density: 0.35, jitter: true, plant: 'bush' },
};

/** Metres between trees along a tree row. */
export const TREE_ROW_SPACING = 7;

/** Deterministic hash of two integers and a seed to [0, 1). */
export function hash01(x: number, z: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** A plant at a grid cell: kind and a variant byte for its shape. */
export interface Plant {
  kind: 'tree' | 'conifer' | 'bush';
  variant: number;
}

/**
 * The plant growing at grid cell (gx, gz) of a vegetation class, if the
 * cell is a planting site; `cellM` is the grid's cell size in metres.
 */
export function plantAt(veg: number, gx: number, gz: number, cellM: number): Plant | null {
  const p = PLANTING[veg];
  if (!p) return null;
  const s = Math.max(1, Math.round(p.spacing / cellM));
  const bx = Math.floor(gx / s);
  const bz = Math.floor(gz / s);
  const jx = p.jitter ? Math.floor(hash01(bx, bz, veg * 10 + 1) * s) : 0;
  const jz = p.jitter ? Math.floor(hash01(bx, bz, veg * 10 + 2) * s) : 0;
  if (gx - bx * s !== jx || gz - bz * s !== jz) return null;
  if (hash01(bx, bz, veg * 10 + 3) >= p.density) return null;
  const variant = Math.floor(hash01(gx, gz, 77) * 256);
  if (p.plant === 'bush') return { kind: 'bush', variant };
  return { kind: veg === VEG_CONIFER_FOREST ? 'conifer' : 'tree', variant };
}

/** Points every `spacing` metres along a polyline (metres). */
export function pointsAlong(
  line: ReadonlyArray<readonly [number, number]>,
  spacing: number,
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let carry = spacing / 2;
  for (let k = 0; k + 1 < line.length; k++) {
    const [ax, az] = line[k]!;
    const [bx, bz] = line[k + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    let t = carry;
    while (t <= len) {
      out.push([ax + ((bx - ax) * t) / len, az + ((bz - az) * t) / len]);
      t += spacing;
    }
    carry = t - len;
  }
  return out;
}

/**
 * Shape of a toy-brick tree (REQ-039), from its variant: trunk height in
 * bricks, crown radius in studs and crown height in bricks.
 */
export function brickTreeShape(variant: number): { trunk: number; radius: number; crown: number } {
  return {
    trunk: 6 + (variant % 4),
    radius: 3 + ((variant >> 2) % 3),
    crown: 6 + ((variant >> 4) % 4),
  };
}

/**
 * Shape of a Duplo-size tree in the surroundings: trunk and crown height
 * in Duplo bricks; the crown is five cells wide with its corners cut.
 */
export function duploTreeShape(variant: number): { trunk: number; crown: number } {
  return { trunk: 3 + (variant % 2), crown: 3 + ((variant >> 1) % 2) };
}
