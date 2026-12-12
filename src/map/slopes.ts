/**
 * Slope and ridge bricks (REQ-041), shaped like the real parts of the
 * parts list (REQ-042, docs/parts.md). A slope brick is one brick high:
 * a row of studs at its top, then the slope falling over one, two or
 * three studs (45°, 25° and 18°). A ridge brick is two studs across and
 * falls to both sides from the ridge in its middle: 45° (one brick high)
 * or 25° (two plates high). Each cell of a piece is one block id:
 *
 *   id = SLOPE_BASE + material * 32 + dir * 8 + form
 *
 * dir 0..3: the cell falls towards +x, -x, +z, -z. Forms: 0 the top row
 * of a slope brick (a full brick with studs); 1 the slope of a 45° brick;
 * 2-3 the slope of a 25° brick (upper, lower cell); 4-6 that of an 18°
 * brick; 7 one half of a 25° ridge brick. A 45° ridge brick is two
 * 45° slope cells back to back.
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

/** The row of studs at the top of a slope brick. */
export const TOP_FORM = 0;
/** One half of a 25° ridge brick. */
export const RIDGE25_FORM = 7;

/** Real slope and ridge pieces (docs/parts.md). */
export type SlopeKind = 'slope45' | 'slope25' | 'slope18' | 'ridge45' | 'ridge25';

export interface SlopePieceType {
  kind: SlopeKind;
  /** Studs along the fall line. */
  depth: number;
  /** Widths (slopes) or lengths (ridges) the part exists in, studs. */
  widths: readonly number[];
  /** Run of the slope cells (studs); 0 for ridges. */
  run: number;
}

export const SLOPE_PIECES: Readonly<Record<SlopeKind, SlopePieceType>> = {
  slope45: { kind: 'slope45', depth: 2, widths: [1, 2, 3, 4, 6, 8], run: 1 },
  slope25: { kind: 'slope25', depth: 3, widths: [1, 2, 3, 4, 6], run: 2 },
  slope18: { kind: 'slope18', depth: 4, widths: [1, 2], run: 3 },
  ridge45: { kind: 'ridge45', depth: 2, widths: [1, 2, 4], run: 0 },
  ridge25: { kind: 'ridge25', depth: 2, widths: [2, 4], run: 0 },
};

/** The slope piece with the given run (1-3 studs). */
export function slopeKindOfRun(run: number): SlopeKind {
  return run <= 1 ? 'slope45' : run === 2 ? 'slope25' : 'slope18';
}

export function slopeId(material: number, dir: SlopeDir, form: number): number {
  return SLOPE_BASE + material * 32 + dir * 8 + form;
}

export function slopeOf(id: number): SlopeCell | null {
  if (!isSlope(id)) return null;
  const k = id - SLOPE_BASE;
  return { material: k >> 5, dir: ((k >> 3) & 3) as SlopeDir, form: k & 7 };
}

/** Whether a block is the top row of a slope brick (drawn as a brick). */
export function isSlopeTop(id: number): boolean {
  return isSlope(id) && ((id - SLOPE_BASE) & 7) === TOP_FORM;
}

/** Slope material index of a plain block id, or -1. */
export function slopeMaterialIndex(id: number): number {
  return SLOPE_MATERIALS.indexOf(id);
}

/** Form of slope cell `seg` (0 = uppermost) in a run of 1-3 studs. */
export function slopeForm(run: number, seg: number): number {
  if (run <= 1) return 1;
  if (run === 2) return 2 + seg;
  return 4 + seg;
}

/** Run (studs) of a slope cell and the cell's place in it; run 0 else. */
export function runOf(form: number): { run: number; seg: number } {
  if (form === 1) return { run: 1, seg: 0 };
  if (form === 2 || form === 3) return { run: 2, seg: form - 2 };
  if (form >= 4 && form <= 6) return { run: 3, seg: form - 4 };
  return { run: 0, seg: 0 };
}

/**
 * Cells of a slope piece from its uphill edge down, as forms; for a ridge
 * piece the cell falling towards the negative axis first.
 */
export function pieceForms(kind: SlopeKind): number[] {
  switch (kind) {
    case 'slope45':
      return [TOP_FORM, 1];
    case 'slope25':
      return [TOP_FORM, 2, 3];
    case 'slope18':
      return [TOP_FORM, 4, 5, 6];
    case 'ridge45':
      return [1, 1];
    case 'ridge25':
      return [RIDGE25_FORM, RIDGE25_FORM];
  }
}

/**
 * Height of the cell's top, as a fraction of the brick, at the uphill
 * edge (hi) and the downhill edge (lo).
 */
export function slopeProfile(form: number): { hi: number; lo: number } {
  if (form === TOP_FORM) return { hi: 1, lo: 1 };
  if (form === RIDGE25_FORM) return { hi: 2 / 3, lo: 0 };
  const { run, seg } = runOf(form);
  return { hi: 1 - seg / run, lo: 1 - (seg + 1) / run };
}

/**
 * The top height (fraction of the brick) at position t (0 uphill edge,
 * 1 downhill edge) along the slope.
 */
export function slopeHeightAt(form: number, t: number): number {
  const p = slopeProfile(form);
  return p.hi + (p.lo - p.hi) * t;
}
