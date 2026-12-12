/**
 * Pitched roofs from LoD2 roof surfaces (REQ-041). Every column of a
 * building part takes the height of the roof surface above it and the
 * surface's downhill direction; the columns are then laid out as courses
 * of real slope bricks (REQ-042), or plain bricks where the surface is
 * nearly flat. Pure so it can be unit-tested.
 */

import { BRICK_HEIGHT } from './scale.ts';
import { RIDGE25_FORM, SLOPE_STEP, type SlopeDir, slopeForm, TOP_FORM } from './slopes.ts';

/** A roof surface: plane h = h0 + ge * e + gn * n over a 2D polygon. */
export interface RoofPlane {
  /** Outline in metres [east, north]. */
  poly: Array<[number, number]>;
  h0: number;
  ge: number;
  gn: number;
  /**
   * Highest point of the real surface (metres): a surface made steeper
   * for the building's one slope (withPitch) is cut flat there, so roofs
   * never rise above their real ridge (REQ-041).
   */
  cap?: number;
}

/** Height of a roof surface over a point, cut at its cap. */
export function planeHeight(p: RoofPlane, e: number, n: number): number {
  const h = p.h0 + p.ge * e + p.gn * n;
  return p.cap === undefined ? h : Math.min(h, p.cap);
}

/** Below this pitch (bricks per stud) a surface counts as flat. */
const FLAT_PITCH = 0.12;

/** Planes of the roof polygons; vertical or degenerate ones are dropped. */
export function roofPlanes(roofs: Array<Array<[number, number, number]>>): RoofPlane[] {
  const planes: RoofPlane[] = [];
  for (const pts of roofs) {
    if (pts.length < 3) continue;
    // Newell's normal of the polygon in (east, north, height).
    let nx = 0;
    let ny = 0;
    let nz = 0;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
      cx += a[0];
      cy += a[1];
      cz += a[2];
    }
    const len = Math.hypot(nx, ny, nz);
    if (len === 0 || Math.abs(nz) / len < 0.2) continue;
    cx /= pts.length;
    cy /= pts.length;
    cz /= pts.length;
    const ge = -nx / nz;
    const gn = -ny / nz;
    planes.push({
      poly: pts.map(([e, n]) => [e, n]),
      h0: cz - ge * cx - gn * cy,
      ge,
      gn,
    });
  }
  return planes;
}

function inside(poly: Array<[number, number]>, e: number, n: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ei, ni] = poly[i]!;
    const [ej, nj] = poly[j]!;
    if (ni > n !== nj > n && e < ((ej - ei) * (n - ni)) / (nj - ni) + ei) hit = !hit;
  }
  return hit;
}

function distance(poly: Array<[number, number]>, e: number, n: number): number {
  if (inside(poly, e, n)) return 0;
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j]!;
    const [bx, by] = poly[i]!;
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((e - ax) * dx + (n - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(e - ax - t * dx, n - ay - t * dy));
  }
  return best;
}

/** Area of a polygon seen from above. */
function area2d(poly: Array<[number, number]>): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    a += poly[j]![0] * poly[i]![1] - poly[i]![0] * poly[j]![1];
  }
  return Math.abs(a) / 2;
}

/**
 * The one slope run (studs per brick: 1 = 45°, 2 = 25°, 3 = 18°) for a
 * building (owner request 2026-12-12: one roof angle per building), from
 * the area-weighted pitch of its sloped surfaces; 0 if all are flat.
 */
export function buildingRun(planes: RoofPlane[]): number {
  let sum = 0;
  let weight = 0;
  for (const p of planes) {
    const g = Math.hypot(p.ge, p.gn);
    if (g / BRICK_HEIGHT < FLAT_PITCH) continue;
    const a = area2d(p.poly) * Math.sqrt(1 + g * g);
    sum += g * a;
    weight += a;
  }
  if (weight === 0) return 0;
  return Math.max(1, Math.min(3, Math.round(BRICK_HEIGHT / (sum / weight))));
}

/**
 * The surfaces turned to the building's one pitch: each sloped surface
 * keeps its direction and its lowest edge (the eaves) and rises one brick
 * per `run` studs; flat surfaces stay.
 */
export function withPitch(planes: RoofPlane[], run: number): RoofPlane[] {
  const target = BRICK_HEIGHT / run;
  return planes.map((p) => {
    const g = Math.hypot(p.ge, p.gn);
    if (g / BRICK_HEIGHT < FLAT_PITCH) return p;
    const heights = p.poly.map(([e, n]) => p.h0 + p.ge * e + p.gn * n);
    const eaves = Math.min(...heights);
    const k = target / g;
    const steeper = { poly: p.poly, h0: eaves + (p.h0 - eaves) * k, ge: p.ge * k, gn: p.gn * k };
    // A steeper surface stops at the real ridge height (flat on top).
    return k > 1 ? { ...steeper, cap: Math.max(...heights) } : steeper;
  });
}

/** The roof surface over a point: the one containing it, else the nearest. */
export function planeAt(planes: RoofPlane[], e: number, n: number): RoofPlane | null {
  let best: RoofPlane | null = null;
  let bestD = Infinity;
  let bestH = -Infinity;
  for (const p of planes) {
    const d = distance(p.poly, e, n);
    const h = planeHeight(p, e, n);
    // Inside several (seen from above, overlaps at edges): the highest.
    if (d < bestD - 1e-6 || (d < bestD + 1e-6 && h > bestH)) {
      best = p;
      bestD = d;
      bestH = h;
    }
  }
  return best;
}

/** Roof column: height in bricks above the floor and the surface's slope. */
export interface RoofColumn {
  /** Roof height at the column centre, bricks above the floor. */
  rows: number;
  /** Downhill direction (x or z) and run in studs (1-3); 0 when flat. */
  dir: SlopeDir;
  run: number;
}

/**
 * Roof column for a column centre (metres) given the floor height (metres
 * above sea level, on the brick grid) and metres per stud.
 */
export function roofColumn(
  planes: RoofPlane[],
  e: number,
  n: number,
  floorM: number,
  metersPerStud: number,
): RoofColumn | null {
  const p = planeAt(planes, e, n);
  if (!p) return null;
  const metersPerBrick = metersPerStud * BRICK_HEIGHT;
  const h = planeHeight(p, e, n);
  // Cut flat at the real ridge height: a flat roof brick there.
  const capped = p.cap !== undefined && p.h0 + p.ge * e + p.gn * n >= p.cap;
  const pitch = capped ? 0 : Math.hypot(p.ge, p.gn) / BRICK_HEIGHT;
  // Downhill is against the gradient; grid x is east and z is north.
  const dir: SlopeDir =
    Math.abs(p.ge) >= Math.abs(p.gn) ? (p.ge < 0 ? 0 : 1) : p.gn < 0 ? 2 : 3;
  const run = pitch < FLAT_PITCH ? 0 : Math.max(1, Math.min(3, Math.round(1 / pitch)));
  return { rows: (h - floorM) / metersPerBrick, dir, run };
}

/** What a column's top brick is. */
export interface RoofTop {
  /** Brick row (above the floor) of the top brick. */
  row: number;
  /** Slope cell direction and form, or null for a plain flat-roof brick. */
  slope: { dir: SlopeDir; form: number } | null;
}

/** The roof as real slope pieces: top bricks and the stud rows under them. */
export interface RoofCourses {
  tops: Map<number, RoofTop>;
  /** Stud rows of slope bricks below a column's top: column, row, dir. */
  studs: Array<{ c: number; row: number; dir: SlopeDir }>;
  /** Ridge bricks above the top, on two faces' stud rows back to back. */
  caps: Array<{ c: number; row: number; dir: SlopeDir; form: number }>;
}

/**
 * Lay the roof columns out as courses of real slope bricks (REQ-042).
 * Columns are indexed z * size + x. Along each fall line, neighbouring
 * columns on the same brick row form one course of the building's one
 * slope (run r: 1 = 45°, 2 = 25°, 3 = 18°), whose row of studs lies in the
 * next column uphill, under that column's top. A longer course is flat
 * bricks up to its own stud row and the last r columns; a shorter one is
 * bricks with studs. Where the faces' stud rows meet back to back, a
 * ridge brick lies on top. The uppermost course of a fall
 * line has no column above it: its first column is the stud row itself,
 * unless the opposite face meets it with a single column on the same row,
 * where the two become a 45° ridge brick.
 */
export function roofCourses(cols: Map<number, RoofColumn>, size: number): RoofCourses {
  const tops = new Map<number, RoofTop>();
  const studs: RoofCourses['studs'] = [];
  const rowOf = (c: number) => Math.max(0, Math.floor(cols.get(c)!.rows));
  const stepOf = (dir: SlopeDir) => {
    const [sx, sz] = SLOPE_STEP[dir]!;
    return sx + sz * size;
  };
  const sameCourse = (c: number, o: number, dir: SlopeDir, row: number) => {
    const col = cols.get(o);
    return col !== undefined && col.run > 0 && col.dir === dir && rowOf(o) === row && neighbours(c, o, size);
  };
  for (const [c, col] of cols) {
    const row = rowOf(c);
    if (col.run === 0) {
      tops.set(c, { row: Math.max(0, Math.round(col.rows) - 1), slope: null });
      continue;
    }
    const step = stepOf(col.dir);
    // Position in the course: columns uphill and downhill on this row.
    let up = 0;
    while (sameCourse(c - up * step, c - (up + 1) * step, col.dir, row)) up++;
    let down = 0;
    while (sameCourse(c + down * step, c + (down + 1) * step, col.dir, row)) down++;
    const k = up + down + 1;
    const first = c - up * step;
    const above = first - step;
    const aboveCol = cols.get(above);
    // Under a column of the opposite face (past the ridge) the stud row
    // would clash with that face's own: then this course starts with it.
    const hasAbove =
      aboveCol !== undefined &&
      aboveCol.run > 0 &&
      aboveCol.dir === col.dir &&
      neighbours(first, above, size) &&
      rowOf(above) > row;
    const r = Math.min(3, col.run);
    let slopeCells = k;
    let i = up;
    if (!hasAbove) {
      // A single column meeting the opposite face on its row: 45° ridge brick.
      const opposite = aboveCol !== undefined && aboveCol.run > 0 && stepOf(aboveCol.dir) === -step;
      if (r === 1 && k === 1 && opposite && rowOf(above) === row && courseLength(cols, above, size, rowOf) === 1) {
        tops.set(c, { row, slope: { dir: col.dir, form: slopeForm(1, 0) } });
        continue;
      }
      // Else the first column is the stud row.
      if (i === 0) {
        tops.set(c, { row, slope: { dir: col.dir, form: TOP_FORM } });
        continue;
      }
      slopeCells = k - 1;
      i -= 1;
    }
    // One angle per building: a course has exactly r slope cells. A
    // shorter one is bricks with studs; a longer one is plain bricks,
    // then its own stud row and the slope.
    if (slopeCells < r) {
      tops.set(c, { row, slope: { dir: col.dir, form: TOP_FORM } });
      continue;
    }
    if (slopeCells > r) {
      const flat = slopeCells - r - 1;
      if (i < flat) tops.set(c, { row, slope: null });
      else if (i === flat) tops.set(c, { row, slope: { dir: col.dir, form: TOP_FORM } });
      else tops.set(c, { row, slope: { dir: col.dir, form: slopeForm(r, i - flat - 1) } });
      continue;
    }
    tops.set(c, { row, slope: { dir: col.dir, form: slopeForm(r, i) } });
    if (hasAbove && i === 0) studs.push({ c: above, row, dir: col.dir });
  }
  // Ridge bricks as the last piece: where the stud rows of two faces meet
  // back to back on the same row, a ridge brick lies on top of them.
  const caps: RoofCourses['caps'] = [];
  for (const [a, ta] of tops) {
    if (ta.slope?.form !== TOP_FORM) continue;
    const ca = cols.get(a)!;
    const b = a - stepOf(ca.dir);
    const tb = tops.get(b);
    const cb = cols.get(b);
    if (!tb || !cb || tb.slope?.form !== TOP_FORM || tb.row !== ta.row || !neighbours(a, b, size)) continue;
    if (stepOf(cb.dir) !== -stepOf(ca.dir) || a > b) continue;
    const form = ca.run <= 1 ? slopeForm(1, 0) : RIDGE25_FORM;
    caps.push({ c: a, row: ta.row + 1, dir: ca.dir, form });
    caps.push({ c: b, row: ta.row + 1, dir: cb.dir, form });
  }
  return { tops, studs, caps };
}

/** Whether two column indices are grid neighbours (no row wrap). */
function neighbours(a: number, b: number, size: number): boolean {
  const d = Math.abs(a - b);
  return d === size || (d === 1 && Math.floor(a / size) === Math.floor(b / size));
}

/** Columns in the course of column c along its fall line. */
function courseLength(
  cols: Map<number, RoofColumn>,
  c: number,
  size: number,
  rowOf: (c: number) => number,
): number {
  const col = cols.get(c)!;
  const [sx, sz] = SLOPE_STEP[col.dir]!;
  const step = sx + sz * size;
  const row = rowOf(c);
  let n = 1;
  for (const s of [step, -step]) {
    for (let o = c + s; ; o += s) {
      const oc = cols.get(o);
      if (!oc || oc.run === 0 || oc.dir !== col.dir || rowOf(o) !== row || !neighbours(o - s, o, size)) break;
      n++;
    }
  }
  return n;
}
