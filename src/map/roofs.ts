/**
 * Pitched roofs from LoD2 roof surfaces (REQ-041). Every column of a
 * building part takes the height of the roof surface above it; the top
 * brick is a slope brick falling in that surface's downhill direction
 * (snapped to x or z) with the run closest to its pitch, a ridge brick
 * where the column is higher than both neighbours along that axis, or a
 * plain brick where the surface is nearly flat. Pure so it can be
 * unit-tested.
 */

import { BRICK_HEIGHT } from './scale.ts';
import { ridgeForm, type SlopeDir, slopeForm } from './slopes.ts';

/** A roof surface: plane h = h0 + ge * e + gn * n over a 2D polygon. */
export interface RoofPlane {
  /** Outline in metres [east, north]. */
  poly: Array<[number, number]>;
  h0: number;
  ge: number;
  gn: number;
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

/** The roof surface over a point: the one containing it, else the nearest. */
export function planeAt(planes: RoofPlane[], e: number, n: number): RoofPlane | null {
  let best: RoofPlane | null = null;
  let bestD = Infinity;
  let bestH = -Infinity;
  for (const p of planes) {
    const d = distance(p.poly, e, n);
    const h = p.h0 + p.ge * e + p.gn * n;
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
  const h = p.h0 + p.ge * e + p.gn * n;
  const pitch = Math.hypot(p.ge, p.gn) / BRICK_HEIGHT;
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
  /** Slope form and direction, or null for a plain flat-roof brick. */
  slope: { dir: SlopeDir; form: number } | null;
}

/**
 * The top brick of a column from its roof height and its neighbours along
 * the slope axis (`before`/`after`: rows of the columns at -1 and +1 along
 * that axis, or null outside the building).
 */
export function roofTop(c: RoofColumn, before: number | null, after: number | null): RoofTop {
  if (c.run === 0) return { row: Math.max(0, Math.round(c.rows) - 1), slope: null };
  const row = Math.floor(c.rows);
  const f = c.rows - row;
  // A peak: both neighbours along the axis are clearly lower.
  const drop = 0.25 / c.run;
  if (before !== null && after !== null && before < c.rows - drop && after < c.rows - drop) {
    return { row: Math.max(0, Math.ceil(c.rows) - 1), slope: { dir: c.dir, form: ridgeForm(c.run) } };
  }
  // The cell's part of the run from where the surface crosses it.
  const seg = Math.max(0, Math.min(c.run - 1, Math.floor((1 - f) * c.run)));
  return { row, slope: { dir: c.dir, form: slopeForm(c.run, seg) } };
}
