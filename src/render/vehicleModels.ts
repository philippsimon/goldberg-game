/**
 * Shapes of the toy cars and brick animals (REQ-094, REQ-098): cars in
 * the style of small die-cast models with glossy paint, dark tinted
 * windows, a black base, chrome bumpers and thick wheels; animals from
 * plain bricks. Own designs, no real makes or signs.
 */

import { VEHICLES, type VehicleKind } from '../vehicles.ts';

export type Rgb = readonly [number, number, number];

const GLASS: Rgb = [34, 52, 72];
export const BASE: Rgb = [30, 30, 34];
const TYRE: Rgb = [22, 22, 24];
export const CHROME: Rgb = [206, 212, 220];
const LAMP: Rgb = [255, 244, 190];
const TAIL: Rgb = [190, 20, 24];
const WHITE: Rgb = [244, 244, 240];

/** Outline at one height: from `back` to `front` along z, half width. */
interface Ring {
  y: number;
  back: number;
  front: number;
  half: number;
  /** Corner radius. */
  r: number;
}

/** Collects coloured triangles of one car. */
export class CarMeshBuilder {
  readonly positions: number[] = [];
  readonly indices: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];

  private vertex(p: Rgb, n: Rgb, c: Rgb): number {
    this.positions.push(...p);
    this.normals.push(...n);
    this.colors.push(c[0] / 255, c[1] / 255, c[2] / 255, 1);
    return this.positions.length / 3 - 1;
  }

  /** Triangle seen from outside along `out`, whatever its corner order. */
  private triangle(a: number, b: number, c: number, out: Rgb): void {
    const p = (i: number): Rgb => [this.positions[3 * i]!, this.positions[3 * i + 1]!, this.positions[3 * i + 2]!];
    const [pa, pb, pc] = [p(a), p(b), p(c)];
    const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]] as const;
    const v = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]] as const;
    const facing =
      (u[1] * v[2] - u[2] * v[1]) * out[0] + (u[2] * v[0] - u[0] * v[2]) * out[1] + (u[0] * v[1] - u[1] * v[0]) * out[2];
    // Babylon's front faces run clockwise seen from outside.
    if (facing > 0) this.indices.push(a, c, b);
    else this.indices.push(a, b, c);
  }

  /** A body through stacked outlines with rounded corners, closed on top. */
  loft(rings: readonly Ring[], color: Rgb, topColor: Rgb = color): void {
    const outlines = rings.map(ringPoints);
    for (let i = 0; i + 1 < rings.length; i++) {
      const lo = outlines[i]!;
      const hi = outlines[i + 1]!;
      const row = (points: typeof lo, y: number): number[] =>
        points.map((q, j) => {
          // Lean of the side between the two outlines.
          const run = (lo[j]!.x - hi[j]!.x) * q.nx + (lo[j]!.z - hi[j]!.z) * q.nz;
          const rise = rings[i + 1]!.y - rings[i]!.y;
          const len = Math.hypot(run, rise) || 1;
          return this.vertex([q.x, y, q.z], [(q.nx * rise) / len, run / len, (q.nz * rise) / len], color);
        });
      const a = row(lo, rings[i]!.y);
      const b = row(hi, rings[i + 1]!.y);
      for (let j = 0; j < lo.length; j++) {
        const n = (j + 1) % lo.length;
        const out: Rgb = [lo[j]!.nx + lo[n]!.nx, 0.01, lo[j]!.nz + lo[n]!.nz];
        this.triangle(a[j]!, a[n]!, b[n]!, out);
        this.triangle(a[j]!, b[n]!, b[j]!, out);
      }
    }
    const last = rings[rings.length - 1]!;
    const top = outlines[outlines.length - 1]!.map((q) => this.vertex([q.x, last.y, q.z], [0, 1, 0], topColor));
    for (let j = 1; j + 1 < top.length; j++) this.triangle(top[0]!, top[j]!, top[j + 1]!, [0, 1, 0]);
  }

  /** The same beside the middle line, e.g. a track. */
  loftAt(x: number, rings: readonly Ring[], color: Rgb): void {
    const from = this.positions.length;
    this.loft(rings, color);
    for (let i = from; i < this.positions.length; i += 3) this.positions[i]! += x;
  }

  /** Two rows of flat studs on a brick animal's back. */
  studs(x0: number, y: number, z0: number, width: number, length: number, color: Rgb): void {
    for (const k of [0.25, 0.75]) {
      for (let z = z0 + 0.6; z < z0 + length - 0.3; z += 1.2) {
        const x = x0 + width * k;
        this.box(x - 0.28, y, z - 0.28, x + 0.28, y + 0.16, z + 0.28, color);
      }
    }
  }

  /** A plain box between two corners. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: Rgb): void {
    const at = (i: number, a: number, b: number): number => (i ? b : a);
    for (const axis of [0, 1, 2]) {
      for (const side of [0, 1]) {
        const n: [number, number, number] = [0, 0, 0];
        n[axis] = side ? 1 : -1;
        const corner = (i: number, j: number): number => {
          const bits = [0, 0, 0];
          bits[axis] = side;
          bits[(axis + 1) % 3] = i;
          bits[(axis + 2) % 3] = j;
          return this.vertex([at(bits[0]!, x0, x1), at(bits[1]!, y0, y1), at(bits[2]!, z0, z1)], n, color);
        };
        const [a, b, c, d] = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
        this.triangle(a, b, c, n);
        this.triangle(a, c, d, n);
      }
    }
  }

  /** A wheel on the x axis with a chrome hub on its outer side. */
  wheel(x: number, z: number, radius: number, width: number, hub: Rgb = CHROME): void {
    const outer = Math.sign(x);
    const steps = 16;
    const disc = (r: number, at: number, color: Rgb): void => {
      const n: Rgb = [outer, 0, 0];
      const mid = this.vertex([at, radius, z], n, color);
      const rim: number[] = [];
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        rim.push(this.vertex([at, radius + Math.cos(a) * r, z + Math.sin(a) * r], n, color));
      }
      for (let i = 0; i < steps; i++) this.triangle(mid, rim[i]!, rim[(i + 1) % steps]!, n);
    };
    for (let i = 0; i < steps; i++) {
      const corner = (k: number, side: number): number => {
        const a = (k / steps) * Math.PI * 2;
        const n: Rgb = [0, Math.cos(a), Math.sin(a)];
        return this.vertex([x + (side * width) / 2, radius + n[1] * radius, z + n[2] * radius], n, TYRE);
      };
      const mid = ((i + 0.5) / steps) * Math.PI * 2;
      const out: Rgb = [0, Math.cos(mid), Math.sin(mid)];
      const [a, b, c, d] = [corner(i, -1), corner(i + 1, -1), corner(i + 1, 1), corner(i, 1)];
      this.triangle(a, b, c, out);
      this.triangle(a, c, d, out);
    }
    disc(radius, x + (outer * width) / 2, TYRE);
    disc(radius * 0.6, x + outer * (width / 2 + 0.02), hub);
  }

  /** A flat disc facing up. */
  disc(x: number, y: number, z: number, radius: number, color: Rgb): void {
    const steps = 20;
    const mid = this.vertex([x, y, z], [0, 1, 0], color);
    const rim: number[] = [];
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      rim.push(this.vertex([x + Math.sin(a) * radius, y, z + Math.cos(a) * radius], [0, 1, 0], color));
    }
    for (let i = 0; i < steps; i++) this.triangle(mid, rim[i]!, rim[(i + 1) % steps]!, [0, 1, 0]);
  }
}

/** Points around a rounded outline with their outward directions. */
function ringPoints(ring: Ring): Array<{ x: number; z: number; nx: number; nz: number }> {
  const out: Array<{ x: number; z: number; nx: number; nz: number }> = [];
  const steps = 4;
  for (const [sx, sz, from] of [
    [1, 1, 0],
    [1, -1, 1],
    [-1, -1, 2],
    [-1, 1, 3],
  ] as const) {
    const cx = sx * (ring.half - ring.r);
    const cz = (sz > 0 ? ring.front : ring.back) - sz * ring.r;
    for (let i = 0; i <= steps; i++) {
      // From +z round to +x and on, a quarter per corner.
      const a = ((from + i / steps) * Math.PI) / 2;
      const nx = Math.sin(a);
      const nz = Math.cos(a);
      out.push({ x: cx + nx * ring.r, z: cz + nz * ring.r, nx, nz });
    }
  }
  return out;
}


/** Where the driver looks out: along the car, and height of the roof or back. */
export interface Seat {
  z: number;
  /** Feet of the driver above the ground. */
  y: number;
}

export interface VehicleModel {
  body: CarMeshBuilder;
  seat: Seat;
  /** Legs of an animal: hip joints; each leg hangs down from its joint. */
  legs: Array<{ x: number; y: number; z: number; mesh: CarMeshBuilder }>;
}

const BLUE: Rgb = [30, 90, 230];
const YELLOW: Rgb = [250, 200, 40];
const BEAK: Rgb = [246, 160, 30];
const COMB: Rgb = [214, 40, 40];
const HOOF: Rgb = [52, 44, 40];
const PINK: Rgb = [232, 170, 160];
/** Feet below the roof so that head and shoulders look out. */
const STANDING = 2.75;

const shade = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

/** The round opening in the roof the driver looks out of. */
function sunroof(b: CarMeshBuilder, y: number, z: number): Seat {
  b.disc(0, y + 0.03, z, 1.05, CHROME);
  b.disc(0, y + 0.05, z, 0.92, BASE);
  return { z, y: y - STANDING };
}

/** Wheels, black base and bumpers every road car has. */
function chassis(b: CarMeshBuilder, l: number, w: number, axles: readonly number[], radius = 0.95): void {
  for (const z of axles) for (const x of [-1, 1]) b.wheel(x * (w - 0.45), z, radius, 0.9);
  b.loft([{ y: 0.5, back: -l + 0.3, front: l - 0.3, half: w - 0.95, r: 0.5 }, { y: 1, back: -l + 0.2, front: l - 0.2, half: w - 0.9, r: 0.5 }], BASE);
  for (const [back, front] of [[l - 1.2, l], [-l, -l + 1.2]] as const) {
    b.loft([{ y: 0.85, back, front, half: w - 0.45, r: 0.5 }, { y: 1.25, back, front, half: w - 0.45, r: 0.5 }], CHROME);
  }
}

function lamps(b: CarMeshBuilder, l: number, w: number, top: number): void {
  for (const x of [-1, 1]) {
    b.box(x * (w - 1) - 0.4, 1.35, l - 0.9, x * (w - 1) + 0.4, top - 0.18, l - 0.03, LAMP);
    b.box(x * (w - 0.9) - 0.35, 1.35, -l + 0.05, x * (w - 0.9) + 0.35, top - 0.15, -l + 0.7, TAIL);
  }
}

interface Cabin {
  belt: number;
  roof: number;
  back: number;
  front: number;
  topBack: number;
  topFront: number;
  seat: number;
}

/** Cars with a bonnet and a cabin. */
function roadCar(kind: VehicleKind, paint: Rgb, c: Cabin): VehicleModel {
  const b = new CarMeshBuilder();
  const l = VEHICLES[kind].length / 2;
  const w = VEHICLES[kind].width / 2;
  chassis(b, l, w, [l - 2.2, -l + 2.3]);
  b.loft(
    [
      { y: 1, back: -l + 0.2, front: l - 0.2, half: w - 0.3, r: 0.9 },
      { y: 1.5, back: -l + 0.1, front: l - 0.1, half: w - 0.05, r: 1 },
      { y: c.belt - 0.3, back: -l + 0.2, front: l - 0.35, half: w - 0.1, r: 1.1 },
      { y: c.belt, back: -l + 0.5, front: l - 0.8, half: w - 0.45, r: 1.1 },
    ],
    paint,
  );
  cabin(b, w, paint, c);
  const seat = sunroof(b, c.roof, c.seat);
  lamps(b, l, w, c.belt);
  return { body: b, seat, legs: [] };
}

/** Windows all around and the roof on top. */
function cabin(b: CarMeshBuilder, w: number, paint: Rgb, c: Cabin): void {
  b.loft(
    [
      { y: c.belt - 0.05, back: c.back, front: c.front, half: w - 0.55, r: 0.7 },
      { y: c.roof - 0.25, back: c.topBack, front: c.topFront, half: w - 0.95, r: 0.6 },
    ],
    GLASS,
  );
  b.loft(
    [
      { y: c.roof - 0.25, back: c.topBack - 0.08, front: c.topFront + 0.08, half: w - 0.88, r: 0.65 },
      { y: c.roof - 0.08, back: c.topBack, front: c.topFront, half: w - 0.92, r: 0.6 },
      { y: c.roof, back: c.topBack + 0.2, front: c.topFront - 0.2, half: w - 1.1, r: 0.5 },
    ],
    paint,
  );
}

const SALOON: Cabin = { belt: 2.3, roof: 3.5, back: -3.9, front: 2.3, topBack: -2.7, topFront: 1.1, seat: -0.6 };

/** Long boxy vehicles: coach and fire engine. */
function longCar(kind: 'coach' | 'fire', paint: Rgb): VehicleModel {
  const b = new CarMeshBuilder();
  const { length, width, height } = VEHICLES[kind];
  const l = length / 2;
  const w = width / 2;
  chassis(b, l, w, [l - 3, -l + 3.4], 1.1);
  const roof = height - 0.2;
  b.loft([{ y: 1, back: -l + 0.2, front: l - 0.2, half: w - 0.1, r: 0.6 }, { y: 2.5, back: -l + 0.1, front: l - 0.1, half: w, r: 0.6 }], paint);
  if (kind === 'coach') {
    b.loft([{ y: 2.5, back: -l + 0.2, front: l - 0.2, half: w - 0.08, r: 0.6 }, { y: roof - 0.7, back: -l + 0.3, front: l - 0.4, half: w - 0.15, r: 0.6 }], GLASS);
    b.loft([{ y: roof - 0.7, back: -l + 0.2, front: l - 0.3, half: w - 0.08, r: 0.6 }, { y: roof, back: -l + 0.5, front: l - 0.6, half: w - 0.4, r: 0.6 }], paint, WHITE);
    // Roof hatches.
    for (const z of [-5.5, -1.5]) b.box(-0.9, roof - 0.02, z, 0.9, roof + 0.12, z + 1.8, CHROME);
  } else {
    // Crew cabin in front, equipment body behind, a ladder on top.
    b.loft([{ y: 2.5, back: l - 5, front: l - 0.2, half: w - 0.1, r: 0.6 }, { y: roof - 0.6, back: l - 4.9, front: l - 0.8, half: w - 0.25, r: 0.6 }], GLASS);
    b.loft([{ y: roof - 0.6, back: l - 5, front: l - 0.7, half: w - 0.18, r: 0.6 }, { y: roof, back: l - 4.7, front: l - 1, half: w - 0.5, r: 0.6 }], paint);
    b.loft([{ y: 2.5, back: -l + 0.2, front: l - 5.2, half: w - 0.05, r: 0.4 }, { y: roof - 0.4, back: -l + 0.2, front: l - 5.2, half: w - 0.05, r: 0.4 }], paint, CHROME);
    for (const x of [-0.75, 0.75]) b.box(x - 0.13, roof - 0.35, -l + 0.1, x + 0.13, roof + 0.05, l - 5.3, WHITE);
    for (let z = -l + 0.6; z < l - 5.5; z += 1.1) b.box(-0.75, roof - 0.3, z, 0.75, roof - 0.08, z + 0.22, WHITE);
    b.box(-w + 0.05, 1.7, -l + 0.4, -w + 0.02, 2, l - 0.8, WHITE);
    b.box(w - 0.02, 1.7, -l + 0.4, w + 0.03, 2, l - 0.8, WHITE);
    blueLights(b, roof, l - 1.6, w);
    // The water cannon on the front bumper (REQ-101).
    b.box(-0.5, 2.4, l - 0.9, 0.5, 2.7, l - 0.2, CHROME);
    b.box(-0.28, 2.65, l - 0.9, 0.28, 3.2, l, CHROME);
  }
  const seat = sunroof(b, roof, l - 3.1);
  lamps(b, l, w, 2.3);
  return { body: b, seat, legs: [] };
}

function blueLights(b: CarMeshBuilder, y: number, z: number, w: number): void {
  b.box(-w + 1, y - 0.05, z - 0.3, w - 1, y + 0.1, z + 0.3, CHROME);
  for (const x of [-1, 1]) b.box(x * (w - 1.5) - 0.45, y + 0.05, z - 0.25, x * (w - 1.5) + 0.45, y + 0.42, z + 0.25, BLUE);
}

function tractor(paint: Rgb): VehicleModel {
  const b = new CarMeshBuilder();
  const w = VEHICLES.tractor.width / 2;
  // Big wheels behind, small ones in front, yellow hubs.
  for (const x of [-1, 1]) {
    b.wheel(x * (w - 0.6), -2, 1.75, 1.2, YELLOW);
    b.wheel(x * (w - 0.8), 3, 1, 0.8, YELLOW);
  }
  b.box(-0.9, 0.9, -3.4, 0.9, 1.5, 4, BASE);
  b.loft([{ y: 1.4, back: 0, front: 4.3, half: 1.15, r: 0.3 }, { y: 2.8, back: 0, front: 4.1, half: 1.05, r: 0.4 }, { y: 3, back: 0.2, front: 3.8, half: 0.8, r: 0.4 }], paint);
  b.box(0.5, 2.9, 2.2, 0.8, 4.2, 2.5, CHROME);
  cabin(b, 2.2, paint, { belt: 2, roof: 4.4, back: -3.4, front: 0.3, topBack: -3, topFront: 0, seat: 0 });
  b.box(-1.7, 1.4, -3.5, 1.7, 2.1, 0.2, paint);
  for (const x of [-0.7, 0.7]) b.box(x - 0.25, 1.9, 4.05, x + 0.25, 2.4, 4.35, LAMP);
  return { body: b, seat: sunroof(b, 4.4, -1.5), legs: [] };
}

function tank(paint: Rgb): VehicleModel {
  const b = new CarMeshBuilder();
  const w = VEHICLES.tank.width / 2;
  // Tracks with links, the hull, a round turret and a short barrel.
  for (const x of [-1, 1]) {
    const cx = x * (w - 0.8);
    b.loftAt(cx, [{ y: 0, back: -4.8, front: 4.8, half: 0.75, r: 0.2 }, { y: 0.9, back: -6, front: 6, half: 0.8, r: 0.2 }, { y: 1.7, back: -5.6, front: 5.6, half: 0.8, r: 0.2 }], BASE);
    for (let z = -5.4; z < 5.4; z += 0.9) b.box(cx - 0.8, 1.65, z, cx + 0.8, 1.8, z + 0.45, [66, 66, 70]);
  }
  b.loft([{ y: 0.7, back: -5.6, front: 5.2, half: w - 1.5, r: 0.3 }, { y: 1.9, back: -5.8, front: 5.6, half: w - 1.4, r: 0.4 }, { y: 2.5, back: -5.4, front: 4.2, half: w - 1.5, r: 0.5 }], paint);
  b.loft([{ y: 2.4, back: -3.2, front: 2.2, half: 2.1, r: 1.9 }, { y: 3.7, back: -2.8, front: 1.7, half: 1.8, r: 1.7 }, { y: 4, back: -2.4, front: 1.3, half: 1.5, r: 1.4 }], shade(paint, 1.12));
  b.box(-0.32, 2.85, 1.6, 0.32, 3.45, 6.1, shade(paint, 0.85));
  b.box(-0.42, 2.75, 5.8, 0.42, 3.55, 6.45, BASE);
  for (const x of [-1.2, 1.2]) b.box(x - 0.3, 1.9, 5, x + 0.3, 2.3, 5.5, LAMP);
  return { body: b, seat: sunroof(b, 4, -0.7), legs: [] };
}

/** An animal of bricks: the back at `back`, legs swinging from the hips. */
function legsFor(hips: ReadonlyArray<readonly [number, number]>, y: number, thick: number, color: Rgb, foot: Rgb): VehicleModel['legs'] {
  return hips.map(([x, z]) => {
    const mesh = new CarMeshBuilder();
    const h = thick / 2;
    mesh.box(-h, -y + 0.45, -h, h, 0.3, h, color);
    mesh.box(-h - 0.06, -y, -h - 0.06, h + 0.06, -y + 0.45, h + 0.12, foot);
    return { x, y, z, mesh };
  });
}

function eyes(b: CarMeshBuilder, half: number, y: number, z: number): void {
  for (const x of [-1, 1]) {
    b.box(x * half - 0.06, y, z, x * half + 0.06, y + 0.36, z + 0.36, WHITE);
    b.box(x * half - 0.09, y + 0.06, z + 0.1, x * half + 0.09, y + 0.28, z + 0.32, BASE);
  }
}

function horse(coat: Rgb): VehicleModel {
  const b = new CarMeshBuilder();
  const mane = shade(coat, 0.45);
  b.box(-1.1, 1.9, -2.9, 1.1, 3.7, 1.9, coat);
  b.studs(-1.1, 3.7, -2.9, 2, 4.8, coat);
  // Neck, head and a pale blaze.
  b.box(-0.7, 3.1, 1.3, 0.7, 5.3, 2.5, coat);
  b.box(-0.7, 4.5, 1.9, 0.7, 5.8, 3.4, coat);
  b.box(-0.6, 4.4, 3.4, 0.6, 5.3, 4.4, shade(coat, 1.15));
  b.box(-0.2, 5.25, 3.3, 0.2, 5.84, 3.5, WHITE);
  b.box(-0.25, 3.7, 0.95, 0.25, 6.15, 1.95, mane);
  for (const x of [-0.5, 0.5]) b.box(x - 0.18, 5.8, 2, x + 0.18, 6.4, 2.3, coat);
  eyes(b, 0.7, 5.1, 2.7);
  // Saddle and tail.
  b.box(-1.2, 3, -1.5, 1.2, 3.95, 0.4, [150, 40, 36]);
  b.box(-0.3, 1.7, -3.5, 0.3, 3.6, -2.9, mane);
  return { body: b, seat: { z: -0.5, y: 2.9 }, legs: legsFor([[0.7, 1.4], [-0.7, 1.4], [0.7, -2.4], [-0.7, -2.4]], 2, 0.75, coat, HOOF) };
}

function cow(patch: Rgb): VehicleModel {
  const b = new CarMeshBuilder();
  b.box(-1.4, 1.5, -2.9, 1.4, 3.6, 1.8, WHITE);
  b.studs(-1.4, 3.6, -2.9, 2.6, 4.7, WHITE);
  // Patches, wrapped over the back.
  b.box(-1.44, 2.2, -2.4, 0.3, 3.64, -1.1, patch);
  b.box(0.1, 2.6, -0.6, 1.44, 3.64, 1.2, patch);
  b.box(-1.44, 1.9, 0.2, -0.6, 3.3, 1.3, patch);
  b.box(-0.6, 1.1, -2.1, 0.6, 1.6, -0.9, PINK);
  b.box(-0.9, 2.9, 1.7, 0.9, 4.5, 3.2, patch);
  b.box(-0.3, 3, 3.1, 0.3, 4.54, 3.24, WHITE);
  b.box(-0.8, 2.7, 3.2, 0.8, 3.6, 3.9, PINK);
  for (const x of [-0.35, 0.35]) b.box(x - 0.1, 3.1, 3.85, x + 0.1, 3.3, 3.95, HOOF);
  for (const x of [-1, 1]) {
    b.box(x * 0.9 - 0.12, 4.4, 2, x * 0.9 + 0.12, 5, 2.3, [236, 226, 196]);
    b.box(x * 1.2 - 0.35, 3.8, 1.95, x * 1.2 + 0.35, 4.15, 2.3, patch);
  }
  eyes(b, 0.9, 3.85, 2.6);
  b.box(-0.12, 1.7, -3.2, 0.12, 3.4, -2.9, WHITE);
  b.box(-0.22, 1.3, -3.3, 0.22, 1.8, -2.85, patch);
  return { body: b, seat: { z: -0.6, y: 2.6 }, legs: legsFor([[0.9, 1.2], [-0.9, 1.2], [0.9, -2.3], [-0.9, -2.3]], 1.6, 0.85, WHITE, HOOF) };
}

function chicken(coat: Rgb): VehicleModel {
  const b = new CarMeshBuilder();
  const wing = shade(coat, 0.88);
  b.box(-1, 1.2, -1.4, 1, 2.8, 1.1, coat);
  b.box(-0.8, 0.9, -1, 0.8, 1.2, 0.8, coat);
  for (const x of [-1, 1]) b.box(x * 1.17 - 0.18, 1.5, -1.1, x * 1.17 + 0.18, 2.5, 0.6, wing);
  // Tail feathers, neck and head with comb, beak and wattles.
  b.box(-0.6, 2.3, -2, 0.6, 3.4, -1.4, wing);
  b.box(-0.35, 3, -2.25, 0.35, 3.9, -1.8, coat);
  b.box(-0.6, 2.5, 0.6, 0.6, 4.4, 1.6, coat);
  b.box(-0.15, 4.4, 0.6, 0.15, 4.95, 1.5, COMB);
  b.box(-0.3, 3.5, 1.6, 0.3, 3.85, 2.2, BEAK);
  b.box(-0.2, 3.05, 1.6, 0.2, 3.5, 1.8, COMB);
  eyes(b, 0.6, 3.75, 1.1);
  return { body: b, seat: { z: -0.35, y: 1.75 }, legs: legsFor([[0.5, 0], [-0.5, 0]], 1.1, 0.3, BEAK, BEAK) };
}

/** Build one vehicle, nose to +z, standing on y = 0. */
export function buildVehicle(kind: VehicleKind, paint: Rgb): VehicleModel {
  const w = VEHICLES[kind].width / 2;
  const l = VEHICLES[kind].length / 2;
  switch (kind) {
    case 'sport': {
      const m = roadCar(kind, paint, { belt: 2, roof: 3.1, back: -4, front: 1.7, topBack: -2.7, topFront: 0.3, seat: -1.1 });
      // Two racing stripes and a rear wing.
      for (const x of [-0.45, 0.45]) {
        m.body.box(x - 0.25, 1.9, 1.75, x + 0.25, 2.03, l - 0.95, WHITE);
        m.body.box(x - 0.25, 1.9, -l + 0.6, x + 0.25, 2.03, -4, WHITE);
      }
      m.body.box(-w + 0.4, 2.45, -l + 0.2, w - 0.4, 2.62, -l + 1.2, shade(paint, 0.8));
      for (const x of [-1.5, 1.5]) m.body.box(x - 0.12, 1.9, -l + 0.5, x + 0.12, 2.5, -l + 0.9, BASE);
      return m;
    }
    case 'saloon':
      return roadCar(kind, paint, SALOON);
    case 'taxi': {
      const m = roadCar(kind, paint, SALOON);
      m.body.box(-0.9, 3.45, 0.6, 0.9, 4, 1, YELLOW);
      for (let i = 0; i < 6; i++) m.body.box(-w + 0.75 + i * 0.6, 2.25, l - 1.7 + (i % 2) * 0.35, -w + 1.35 + i * 0.6, 2.34, l - 1.35 + (i % 2) * 0.35, BASE);
      return m;
    }
    case 'police': {
      const m = roadCar(kind, paint, SALOON);
      // Blue bonnet and boot, blue lights.
      m.body.box(-w + 0.8, 2.2, 2.35, w - 0.8, 2.35, l - 1, BLUE);
      m.body.box(-w + 0.8, 2.2, -l + 0.7, w - 0.8, 2.35, -4, BLUE);
      blueLights(m.body, 3.5, 0.85, w);
      return m;
    }
    case 'mini':
      return roadCar(kind, paint, { belt: 2.2, roof: 3.6, back: -3.5, front: 1.7, topBack: -2.9, topFront: 0.9, seat: -0.9 });
    case 'van': {
      const m = roadCar(kind, paint, { belt: 2.5, roof: 4.3, back: -4.9, front: 4, topBack: -4.6, topFront: 3, seat: 1.6 });
      for (const x of [-1.25, 1.25]) m.body.box(x - 0.1, 4.25, -4.2, x + 0.1, 4.5, 0, CHROME);
      return m;
    }
    case 'pickup': {
      const m = roadCar(kind, paint, { belt: 2.3, roof: 3.7, back: -0.9, front: 3.1, topBack: -0.7, topFront: 2.2, seat: 0.9 });
      // An open bed: dark floor between painted sides.
      m.body.box(-w + 0.85, 2.2, -l + 1, w - 0.85, 2.33, -1.1, BASE);
      for (const x of [-1, 1]) m.body.box(x * (w - 0.65) - 0.2, 2.1, -l + 0.8, x * (w - 0.65) + 0.2, 2.7, -1, paint);
      m.body.box(-w + 0.45, 2.1, -l + 0.65, w - 0.45, 2.7, -l + 1, paint);
      return m;
    }
    case 'racer': {
      const b = new CarMeshBuilder();
      // Open wheels, a narrow body and wide wings.
      for (const z of [3.4, -3.4]) for (const x of [-1, 1]) b.wheel(x * (w - 0.6), z, 1.05, 1.2);
      b.box(-w + 0.6, 0.85, -3.6, w - 0.6, 1.05, -3.2, BASE);
      b.box(-w + 0.6, 0.85, 3.2, w - 0.6, 1.05, 3.6, BASE);
      b.loft([{ y: 0.4, back: -4.8, front: 5, half: 1.05, r: 0.5 }, { y: 1.4, back: -4.8, front: 4.8, half: 1, r: 0.6 }, { y: 1.9, back: -4.2, front: 2.6, half: 0.8, r: 0.6 }], paint);
      b.loft([{ y: 0.4, back: -2.4, front: 1.6, half: 1.9, r: 0.6 }, { y: 1.3, back: -2.2, front: 1.2, half: 1.7, r: 0.6 }], paint);
      b.box(-w + 0.3, 0.5, 4.6, w - 0.3, 0.7, l, WHITE);
      b.box(-w + 0.5, 2.2, -l, w - 0.5, 2.4, -l + 1.3, WHITE);
      for (const x of [-1.4, 1.4]) b.box(x - 0.1, 1, -l + 0.3, x + 0.1, 2.3, -l + 0.9, BASE);
      b.disc(0, 1.93, 0.2, 0.78, BASE);
      return { body: b, seat: { z: 0.2, y: 1.95 - STANDING }, legs: [] };
    }
    case 'coach':
    case 'fire':
      return longCar(kind, paint);
    case 'tractor':
      return tractor(paint);
    case 'tank':
      return tank(paint);
    case 'horse':
      return horse(paint);
    case 'cow':
      return cow(paint);
    case 'chicken':
      return chicken(paint);
  }
}
