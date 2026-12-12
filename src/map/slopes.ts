/**
 * Slope and ridge bricks (REQ-041). A slope brick is one brick high and
 * falls over a run of one, two or three studs (about 50°, 31° and 22°);
 * each cell of the run is one block id holding its part of the slope. A
 * ridge brick falls to both sides from a peak in the middle of its cell.
 * The block id encodes the material, the downhill direction and the form:
 *
 *   id = SLOPE_BASE + material * 32 + dir * 8 + form
 *
 * dir 0..3: the slope falls towards +x, -x, +z, -z (a ridge falls both
 * ways along that axis). Forms: 0 run 1; 1-2 run 2 (upper, lower cell);
 * 3-5 run 3; 6 ridge of run 1; 7 ridge of runs 2 and 3.
 */

import { isSlope, SLOPE_BASE, SLOPE_MATERIALS } from './blocks.ts';

export type SlopeDir = 0 | 1 | 2 | 3;

export interface SlopeCell {
  /** Index into SLOPE_MATERIALS. */
  material: number;
  dir: SlopeDir;
  form: number;
}

/** Downhill unit step per direction, [x, z]. */
export const SLOPE_STEP: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export function slopeId(material: number, dir: SlopeDir, form: number): number {
  return SLOPE_BASE + material * 32 + dir * 8 + form;
}

export function slopeOf(id: number): SlopeCell | null {
  if (!isSlope(id)) return null;
  const k = id - SLOPE_BASE;
  return { material: k >> 5, dir: ((k >> 3) & 3) as SlopeDir, form: k & 7 };
}

/** Slope material index of a plain block id, or -1. */
export function slopeMaterialIndex(id: number): number {
  return SLOPE_MATERIALS.indexOf(id);
}

/** Form of cell `seg` (0 = uppermost) in a run of 1-3 studs. */
export function slopeForm(run: number, seg: number): number {
  if (run <= 1) return 0;
  if (run === 2) return 1 + seg;
  return 3 + seg;
}

export function ridgeForm(run: number): number {
  return run <= 1 ? 6 : 7;
}

export function isRidge(form: number): boolean {
  return form >= 6;
}

/** Run (studs) and the cell's place in it. */
export function runOf(form: number): { run: number; seg: number } {
  if (form === 0 || form === 6) return { run: 1, seg: 0 };
  if (form <= 2) return { run: 2, seg: form - 1 };
  if (form <= 5) return { run: 3, seg: form - 3 };
  return { run: 2, seg: 0 };
}

/**
 * Height of the cell's top, as a fraction of the brick, at the uphill
 * edge (hi) and the downhill edge (lo). A ridge peaks at 1 in the middle
 * and is `lo` at both edges.
 */
export function slopeProfile(form: number): { hi: number; lo: number; ridge: boolean } {
  if (isRidge(form)) {
    const run = form === 6 ? 1 : 2;
    return { hi: 1 - 0.5 / run, lo: 1 - 0.5 / run, ridge: true };
  }
  const { run, seg } = runOf(form);
  return { hi: 1 - seg / run, lo: 1 - (seg + 1) / run, ridge: false };
}

/**
 * The top height (fraction of the brick) at position t (0 uphill edge,
 * 1 downhill edge) along the slope.
 */
export function slopeHeightAt(form: number, t: number): number {
  const p = slopeProfile(form);
  if (p.ridge) return t <= 0.5 ? p.lo + (1 - p.lo) * (t / 0.5) : 1 - (1 - p.lo) * ((t - 0.5) / 0.5);
  return p.hi + (p.lo - p.hi) * t;
}
