/**
 * Toy cars and animals to ride (REQ-094, REQ-098), called cars here for
 * short: they stand at the school and along the streets, and players get
 * into them and drive, seen from above. src/vehicles.ts lists the kinds.
 * Pure logic (parking, driving, collisions, getting out);
 * src/render/cars.ts draws them.
 *
 * Yaw as everywhere: 0 faces +z (north), positive turns to +x (right).
 */

import { BLOCK_IDS } from './map/blocks.ts';
import { getBlock, hasColumn, inGrid, type VoxelWorld } from './map/model.ts';
import { METERS_PER_STUD, PLATE_HEIGHT } from './map/scale.ts';
import type { NamedStreet } from './map/streets.ts';
import { WRECKED } from './net/protocol.ts';
import {
  blocksPlayer,
  bodyFits,
  DUPLO_STEP_PLATES,
  GRAVITY,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  STEP_PLATES,
  TERMINAL_SPEED,
} from './player.ts';
import { LONGEST, vehicleLook, type VehicleSpec, YARD_KINDS } from './vehicles.ts';

/** Speed in reverse, studs per second (proposed). */
export const REVERSE_SPEED = 14;
/** Studs per second squared (proposed). */
const BRAKING = 60;
const ROLLING = 9;
const HANDBRAKE = 34;
/** Largest steering angle. */
const MAX_STEER = 0.62;
/** Sideways grip: how fast sliding stops, per second; low with the handbrake. */
const GRIP = 9;
const DRIFT_GRIP = 1.6;
/** Most sideways acceleration in a bend, so fast bends are wider. */
const CORNERING = 62;
/** Speed kept after bouncing off a wall. */
const BOUNCE = 0.25;
/** Speed through water (proposed). */
const WADING = 0.35;
/** Longest move per physics step (studs): shorter than a column. */
const MAX_MOVE = 0.4;

/**
 * From this speed (studs per second, about 16 km/h, proposed) a car
 * cannot be stopped by gingerbread men, breaks those it hits, and
 * scores for hitting another player (REQ-096).
 */
export const FAST_CAR = 12;
/** Seconds until hitting the same player counts again (proposed). */
export const BUMP_PAUSE = 3;

/** Damage from which a car smokes (proposed). */
export const SMOKING = 40;
/** Seconds until a new car stands where the broken one was parked (proposed). */
export const CAR_RESPAWN_SECONDS = 30;
/** Speed against an obstacle from which a car breaks it (proposed). */
export const SMASH_SPEED = 18;
/** Speed kept after breaking through. */
const SMASH_KEEP = 0.72;

/**
 * Damage of a crash: breaking through hurts less than a hard stop, and
 * each kind of vehicle takes it differently (REQ-098).
 */
export function crashDamage(id: number, impact: number, brokeThrough: boolean): number {
  return (brokeThrough ? 2 + impact * 0.1 : impact * 0.2) / vehicleLook(id).spec.toughness;
}

/** Damage of a tank shot to a car with toughness 1 (REQ-101, proposed). */
const SHOT_DAMAGE = 60;

/** Damage of a tank shot that bursts at a point, 0 when it is too far. */
export function shotDamage(c: Placed, p: { x: number; y: number; z: number }, radius: number): number {
  const { spec } = vehicleLook(c.id);
  if (p.y < c.y - radius || p.y > c.y + spec.height + radius || distanceToCar(c, p.x, p.z) > radius) return 0;
  return SHOT_DAMAGE / spec.toughness;
}

/** A hard crash while driving (REQ-097). */
export interface Crash {
  /** Speed against the obstacle, studs per second. */
  impact: number;
  /** Solid grid cells in the way; none for another car. */
  cells: Array<[number, number, number]>;
}

/** How close (studs, from the car's outline) a player can get in. */
export const ENTER_REACH = 3;

/** Where a car stands and who drives it (sent in group games). */
export interface CarPlace {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Player id of the driver, or null when parked. */
  driver: number | null;
  /** 0 (new) to WRECKED (REQ-097). */
  damage: number;
}

export interface CarBody {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Velocity, studs per second. */
  vx: number;
  vy: number;
  vz: number;
  onGround: boolean;
}

export interface DriveInput {
  /** Forward 1, brake and reverse -1. */
  throttle: number;
  /** Right 1, left -1. */
  steer: number;
  handbrake: boolean;
}

/** A spot to park a car, before its ground is loaded. */
export interface ParkingSpot {
  id: number;
  x: number;
  z: number;
  yaw: number;
}

export function carBody(id: number, x: number, y: number, z: number, yaw: number): CarBody {
  return { id, x, y, z, yaw, vx: 0, vy: 0, vz: 0, onGround: true };
}

/** Speed along the car's nose; negative in reverse. */
export function forwardSpeed(c: CarBody): number {
  return c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw);
}

const outlines = new Map<VehicleSpec, ReadonlyArray<readonly [number, number]>>();

/** Points of the outline and middle line, [forward, right] in studs. */
function outlineOf(spec: VehicleSpec): ReadonlyArray<readonly [number, number]> {
  const known = outlines.get(spec);
  if (known) return known;
  const points: Array<[number, number]> = [];
  const l = spec.length / 2 - 0.1;
  const w = spec.width / 2 - 0.1;
  const nl = Math.ceil(2 * l);
  const nw = Math.ceil(2 * w);
  for (let i = 0; i <= nl; i++) {
    const f = -l + (2 * l * i) / nl;
    points.push([f, -w], [f, w], [f, 0]);
  }
  for (let i = 1; i < nw; i++) {
    const r = -w + (2 * w * i) / nw;
    points.push([-l, r], [l, r]);
  }
  outlines.set(spec, points);
  return points;
}

/** The distinct columns under a car. */
function columnsUnder(spec: VehicleSpec, x: number, z: number, yaw: number): Array<[number, number]> {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  const seen = new Set<string>();
  const out: Array<[number, number]> = [];
  for (const [f, r] of outlineOf(spec)) {
    const cx = Math.floor(x + f * s + r * c);
    const cz = Math.floor(z + f * c - r * s);
    const key = `${cx},${cz}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([cx, cz]);
  }
  return out;
}

/** Whether the ground at a column is known (tiles load while driving). */
function columnReady(world: VoxelWorld, x: number, z: number): boolean {
  if (hasColumn(world, x, z)) return true;
  return !inGrid(world, x, z) && world.outside !== undefined && world.outside(x, z) !== null;
}

type Probe =
  /** The ground there is still loading. */
  | { kind: 'loading' }
  | { kind: 'blocked' }
  /** Free; `floor` is the highest layer top under the car, if near. */
  | { kind: 'free'; floor: number | null };

/** What a car at this place would touch. Steps up to one brick are ground. */
function probe(world: VoxelWorld, spec: VehicleSpec, x: number, y: number, z: number, yaw: number): Probe {
  const base = Math.floor(y / PLATE_HEIGHT + 1e-6);
  const body = Math.ceil(spec.height / PLATE_HEIGHT);
  const columns = columnsUnder(spec, x, z, yaw);
  if (columns.some(([cx, cz]) => !columnReady(world, cx, cz))) return { kind: 'loading' };
  let floor: number | null = null;
  for (const [cx, cz] of columns) {
    // One Duplo brick outside the toy-brick area, like players (REQ-038).
    const step = base + (inGrid(world, cx, cz) ? STEP_PLATES : DUPLO_STEP_PLATES);
    for (let layer = step; layer < step + body; layer++) {
      if (blocksPlayer(world, cx, layer, cz)) return { kind: 'blocked' };
    }
    for (let top = step; top > base - STEP_PLATES - 1 && top > 0; top--) {
      if (!blocksPlayer(world, cx, top - 1, cz)) continue;
      if (floor === null || top > floor) floor = top;
      break;
    }
  }
  return { kind: 'free', floor };
}

/** The solid cells a car at this place would run into. */
function blockingCells(world: VoxelWorld, spec: VehicleSpec, x: number, y: number, z: number, yaw: number): Array<[number, number, number]> {
  const base = Math.floor(y / PLATE_HEIGHT + 1e-6);
  const body = Math.ceil(spec.height / PLATE_HEIGHT);
  const cells: Array<[number, number, number]> = [];
  for (const [cx, cz] of columnsUnder(spec, x, z, yaw)) {
    const step = base + (inGrid(world, cx, cz) ? STEP_PLATES : DUPLO_STEP_PLATES);
    // Down to the ground: the foot of the wall goes too.
    let from = base;
    while (from < step + body && !blocksPlayer(world, cx, from, cz)) from++;
    for (let layer = from; layer < step + body; layer++) {
      if (blocksPlayer(world, cx, layer, cz)) cells.push([cx, layer, cz]);
    }
  }
  return cells;
}

/** A vehicle's place; the id says what it is. */
export type Placed = Pick<CarPlace, 'id' | 'x' | 'y' | 'z' | 'yaw'>;

/** Circles along a vehicle for contact with others. */
function circlesOf(c: Placed): Array<{ x: number; z: number; r: number }> {
  const { length, width } = vehicleLook(c.id).spec;
  const r = width / 2;
  const n = Math.max(2, Math.ceil(length / width));
  return Array.from({ length: n }, (_, i) => {
    const f = -length / 2 + r + (i / (n - 1)) * (length - 2 * r);
    return { x: c.x + f * Math.sin(c.yaw), z: c.z + f * Math.cos(c.yaw), r };
  });
}

/** How deep two vehicles overlap (studs); 0 when apart. */
export function carOverlap(a: Placed, b: Placed): number {
  const sa = vehicleLook(a.id).spec;
  const sb = vehicleLook(b.id).spec;
  if (a.y >= b.y + sb.height || b.y >= a.y + sa.height) return 0;
  if (Math.hypot(a.x - b.x, a.z - b.z) > (sa.length + sb.length) / 2) return 0;
  let depth = 0;
  const others = circlesOf(b);
  for (const p of circlesOf(a)) {
    for (const q of others) depth = Math.max(depth, p.r + q.r - Math.hypot(p.x - q.x, p.z - q.z));
  }
  return depth;
}

/** Distance (studs) from a point to a car's outline; negative inside. */
export function distanceToCar(c: Omit<Placed, 'y'>, x: number, z: number): number {
  const s = Math.sin(c.yaw);
  const k = Math.cos(c.yaw);
  const { spec } = vehicleLook(c.id);
  const f = Math.abs((x - c.x) * s + (z - c.z) * k) - spec.length / 2;
  const r = Math.abs((x - c.x) * k - (z - c.z) * s) - spec.width / 2;
  return f > 0 && r > 0 ? Math.hypot(f, r) : Math.max(f, r);
}

/** Whether something `radius` wide standing at a point touches a car. */
export function carOverlapsPoint(
  c: Placed,
  p: { x: number; y: number; z: number },
  radius: number,
): boolean {
  return p.y < c.y + vehicleLook(c.id).spec.height && p.y + PLAYER_HEIGHT > c.y && distanceToCar(c, p.x, p.z) < radius;
}

/**
 * Players on foot hit by the driven car (REQ-096): each counts once, and
 * again only after BUMP_PAUSE seconds without touching the car.
 */
export class Bumps {
  private readonly pause = new Map<number, number>();

  /** The players newly hit by the car in this frame of `dt` seconds. */
  update(car: CarBody, players: ReadonlyArray<{ id: number; x: number; y: number; z: number }>, dt: number): number[] {
    for (const [id, left] of this.pause) {
      if (left <= dt) this.pause.delete(id);
      else this.pause.set(id, left - dt);
    }
    const hit: number[] = [];
    for (const p of players) {
      if (!carOverlapsPoint(car, p, PLAYER_RADIUS + 0.3)) continue;
      const fast = Math.abs(forwardSpeed(car)) >= FAST_CAR;
      if (fast && !this.pause.has(p.id)) hit.push(p.id);
      if (fast || this.pause.has(p.id)) this.pause.set(p.id, BUMP_PAUSE);
    }
    return hit;
  }
}

function surfaceFactor(world: VoxelWorld, spec: VehicleSpec, c: CarBody): number {
  const x = Math.floor(c.x);
  const z = Math.floor(c.z);
  // Duplo surroundings that are not loaded as bricks: open country.
  if (!hasColumn(world, x, z)) return world.outsideWater?.(x, z) ? WADING : spec.offroad;
  const layer = Math.floor(c.y / PLATE_HEIGHT + 1e-6);
  if (getBlock(world, x, layer, z) === BLOCK_IDS.water) return WADING;
  const id = getBlock(world, x, layer - 1, z);
  return id === BLOCK_IDS.street || id === BLOCK_IDS.paved || id === BLOCK_IDS.sport ? 1 : spec.offroad;
}

const approach = (v: number, goal: number, step: number): number =>
  v < goal ? Math.min(goal, v + step) : Math.max(goal, v - step);

/**
 * Advance a car by `dt` seconds; `others` are cars in the way. `onCrash`
 * hears of hard crashes and says whether it broke anything (REQ-097).
 */
export function stepCar(
  world: VoxelWorld,
  car: CarBody,
  input: DriveInput,
  dt: number,
  others: readonly Placed[] = [],
  onCrash?: (crash: Crash) => boolean,
): CarBody {
  const c = { ...car };
  const { spec } = vehicleLook(c.id);
  const top = spec.speed * surfaceFactor(world, spec, c);
  // Cap huge frame gaps (e.g. a backgrounded tab), like the player.
  let left = Math.min(dt, 0.25);
  while (left > 1e-9) {
    const h = Math.min(left, 1 / 60, MAX_MOVE / Math.max(1, Math.hypot(c.vx, c.vz) + 1));
    left -= h;
    if (!drive(world, spec, c, input, h, top, others, onCrash)) break;
  }
  return c;
}

/** One small step; false when the ground ahead is still loading. */
function drive(
  world: VoxelWorld,
  spec: VehicleSpec,
  c: CarBody,
  input: DriveInput,
  h: number,
  top: number,
  others: readonly Placed[],
  onCrash?: (crash: Crash) => boolean,
): boolean {
  const s = Math.sin(c.yaw);
  const k = Math.cos(c.yaw);
  let f = c.vx * s + c.vz * k;
  let side = c.vx * k - c.vz * s;
  if (c.onGround) {
    const t = Math.max(-1, Math.min(1, input.throttle));
    if (input.handbrake) f = approach(f, 0, HANDBRAKE * h);
    else if (t > 0 && f < 0) f = approach(f, 0, BRAKING * h);
    else if (t > 0) f = f > top * t ? approach(f, top * t, BRAKING * 0.5 * h) : approach(f, top * t, spec.acceleration * h);
    else if (t < 0 && f > 0) f = approach(f, 0, -t * BRAKING * h);
    else if (t < 0) f = approach(f, REVERSE_SPEED * t, spec.acceleration * h);
    else f = approach(f, 0, ROLLING * h);
    side *= Math.exp(-(input.handbrake ? DRIFT_GRIP : GRIP) * h);
  }
  const steer = Math.max(-1, Math.min(1, input.steer)) * MAX_STEER;
  let turn = (f / spec.wheelbase) * Math.tan(steer);
  const most = CORNERING / Math.max(1, Math.abs(f));
  turn = Math.max(-most, Math.min(most, turn)) * (input.handbrake ? 1.5 : 1);
  if (!c.onGround) turn = 0;
  // The velocity keeps its direction while the car turns: it slides a bit.
  c.vx = f * s + side * k;
  c.vz = f * k - side * s;

  const yaw = c.yaw + turn * h;
  const x = c.x + c.vx * h;
  const z = c.z + c.vz * h;
  const free = (nx: number, nz: number, nyaw: number): Probe => {
    const next = { id: c.id, x: nx, y: c.y, z: nz, yaw: nyaw };
    for (const o of others) {
      const depth = carOverlap(next, o);
      // Cars already touching may move apart.
      if (depth > 0 && depth > carOverlap(c, o)) return { kind: 'blocked' };
    }
    return probe(world, spec, nx, c.y, nz, nyaw);
  };
  let at = free(x, z, yaw);
  if (at.kind === 'loading') {
    c.vx = 0;
    c.vz = 0;
    return false;
  }
  if (at.kind === 'blocked' && onCrash) {
    // Only the speed against the obstacle counts, not that along it.
    const alongX = free(x, c.z, c.yaw).kind === 'free' ? Math.abs(c.vz) : Infinity;
    const alongZ = free(c.x, z, c.yaw).kind === 'free' ? Math.abs(c.vx) : Infinity;
    const impact = free(x, z, c.yaw).kind === 'free' ? 0 : Math.min(alongX, alongZ, Math.hypot(c.vx, c.vz));
    if (impact >= SMASH_SPEED && onCrash({ impact, cells: blockingCells(world, spec, x, c.y, z, yaw) })) {
      c.vx *= SMASH_KEEP;
      c.vz *= SMASH_KEEP;
      at = free(x, z, yaw);
    }
  }
  if (at.kind === 'free') {
    c.x = x;
    c.z = z;
    c.yaw = yaw;
  } else {
    // Along the wall, else a small bounce back.
    const slides: Array<[number, number, number, number, number]> = [
      [x, z, c.yaw, 1, 1],
      [x, c.z, c.yaw, 1, -BOUNCE],
      [c.x, z, c.yaw, -BOUNCE, 1],
    ];
    let slid = false;
    for (const [nx, nz, nyaw, kx, kz] of slides) {
      const p = free(nx, nz, nyaw);
      if (p.kind !== 'free') continue;
      c.x = nx;
      c.z = nz;
      c.vx *= kx;
      c.vz *= kz;
      at = p;
      slid = true;
      break;
    }
    if (!slid) {
      c.vx *= -BOUNCE;
      c.vz *= -BOUNCE;
      at = probe(world, spec, c.x, c.y, c.z, c.yaw);
    }
  }
  const floor = at.kind === 'free' && at.floor !== null ? at.floor * PLATE_HEIGHT : null;
  if (floor !== null && (c.onGround || c.y + c.vy * h <= floor)) {
    // Up and down kerbs and slopes; the drawing smooths it.
    c.y = floor;
    c.vy = 0;
    c.onGround = true;
  } else if (at.kind === 'free') {
    c.onGround = false;
    c.vy = Math.max(-TERMINAL_SPEED, c.vy - GRAVITY * h);
    c.y = Math.max(0, c.y + c.vy * h);
  }
  return true;
}

/** Smallest turn from angle a to b. */
export function turnTo(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

/**
 * Driving with a stick (touch, gamepad): the car heads where the stick
 * points on the screen, north up, and backs up when that is behind it.
 */
export function stickDrive(mx: number, mz: number, car: CarBody): { throttle: number; steer: number } {
  const push = Math.min(1, Math.hypot(mx, mz));
  if (push === 0) return { throttle: 0, steer: 0 };
  const turn = turnTo(car.yaw, Math.atan2(mx, mz));
  if (Math.abs(turn) > 2.1 && forwardSpeed(car) < 10) {
    return { throttle: -push, steer: turn > 0 ? -1 : 1 };
  }
  return { throttle: push, steer: Math.max(-1, Math.min(1, turn * 2)) };
}

/**
 * Height of the camera above the car: farther up when faster (REQ-094),
 * and `farther` for vehicles that shoot, to see where it lands (REQ-101).
 */
export function topCameraHeight(speed: number, farther = false): number {
  return (farther ? 90 : 68) + 0.75 * Math.abs(speed);
}

/** How the body sits on uneven ground: height and nose-up angle. */
export function carStance(world: VoxelWorld, c: Placed): { y: number; pitch: number } {
  const base = Math.floor(c.y / PLATE_HEIGHT + 1e-6);
  const under = (f: number): number => {
    const x = Math.floor(c.x + f * Math.sin(c.yaw));
    const z = Math.floor(c.z + f * Math.cos(c.yaw));
    for (let top = base; top > base - 6 && top > 0; top--) {
      if (blocksPlayer(world, x, top - 1, z)) return top * PLATE_HEIGHT;
    }
    return c.y;
  };
  const { wheelbase } = vehicleLook(c.id).spec;
  const front = under(wheelbase / 2);
  const back = under(-wheelbase / 2);
  return { y: (front + back) / 2, pitch: Math.atan2(front - back, wheelbase) };
}

/** Where the driver stands after getting out, or null without room. */
export function exitSpot(world: VoxelWorld, c: Placed): { x: number; y: number; z: number } | null {
  const s = Math.sin(c.yaw);
  const k = Math.cos(c.yaw);
  const { spec } = vehicleLook(c.id);
  const side = spec.width / 2 + PLAYER_RADIUS + 0.4;
  const end = spec.length / 2 + PLAYER_RADIUS + 0.4;
  // The driver's side (left) first.
  for (const [f, r] of [[0, -side], [0, side], [-end, 0], [end, 0]] as const) {
    const x = c.x + f * s + r * k;
    const z = c.z + f * k - r * s;
    if (!columnReady(world, Math.floor(x), Math.floor(z))) continue;
    for (let up = 0; up <= STEP_PLATES; up++) {
      const y = (Math.floor(c.y / PLATE_HEIGHT + 1e-6) + up) * PLATE_HEIGHT;
      if (bodyFits(world, x, y, z)) return { x, y, z };
    }
  }
  return null;
}

/** Ids of cars along the streets start here; the ones before are at the school. */
export const STREET_CAR_IDS = 100;
/** Studs between parked cars, about 55 m (proposed). */
const PARKING_DISTANCE = 150;
/** Step along a street when looking for the next spot, studs. */
const PARKING_STEP = 11;
/** Narrower ways are paths (metres). */
const MIN_STREET_WIDTH = 5;

/**
 * Parking spots along the named streets (REQ-072 data), on the right
 * side; the same for everyone, since the street file is.
 */
export function streetParking(streets: readonly NamedStreet[]): ParkingSpot[] {
  const spots: ParkingSpot[] = [];
  const cells = new Map<string, ParkingSpot[]>();
  const cellOf = (v: number): number => Math.floor(v / PARKING_DISTANCE);
  for (const street of streets) {
    if (street.width < MIN_STREET_WIDTH) continue;
    for (let i = 0; i + 1 < street.line.length; i++) {
      const [ax, az] = street.line[i]!;
      const [bx, bz] = street.line[i + 1]!;
      const length = Math.hypot(bx - ax, bz - az) / METERS_PER_STUD;
      // Away from the ends, where streets meet and bend.
      const margin = LONGEST;
      if (length < 2 * margin) continue;
      const ux = (bx - ax) / METERS_PER_STUD / length;
      const uz = (bz - az) / METERS_PER_STUD / length;
      for (let d = margin; d <= length - margin; d += PARKING_STEP) {
        const id = STREET_CAR_IDS + spots.length;
        const off = street.width / METERS_PER_STUD / 2 - vehicleLook(id).spec.width / 2 - 0.5;
        const x = ax / METERS_PER_STUD + ux * d + uz * off;
        const z = az / METERS_PER_STUD + uz * d - ux * off;
        const ci = cellOf(x);
        const cj = cellOf(z);
        let free = true;
        for (let j = cj - 1; j <= cj + 1 && free; j++) {
          for (let k = ci - 1; k <= ci + 1 && free; k++) {
            free = !(cells.get(`${k},${j}`) ?? []).some((q) => Math.hypot(q.x - x, q.z - z) < PARKING_DISTANCE);
          }
        }
        if (!free) continue;
        const spot = { id, x, z, yaw: Math.atan2(ux, uz) };
        spots.push(spot);
        const key = `${ci},${cj}`;
        const list = cells.get(key);
        if (list) list.push(spot);
        else cells.set(key, [spot]);
      }
    }
  }
  return spots;
}

/** Most height difference under a parked car, plates (a steep street). */
const PARKING_SLOPE = 6;

/**
 * Ground height for a car parked at a spot; 'loading' while unknown, null
 * where it cannot stand (a wall, a tree or no even ground). `street`
 * asks for a street or paving underneath.
 */
export function parkedHeight(world: VoxelWorld, spot: ParkingSpot, street: boolean): number | 'loading' | null {
  const columns = columnsUnder(vehicleLook(spot.id).spec, spot.x, spot.z, spot.yaw);
  if (columns.some(([x, z]) => !hasColumn(world, x, z))) {
    // Streets outside the toy-brick area have no cars.
    return columns.some(([x, z]) => !inGrid(world, x, z)) ? null : 'loading';
  }
  let low = Infinity;
  let high = 0;
  for (const [x, z] of columns) {
    // From the sky down: under a roof or on a wall is not even ground.
    let top = world.height;
    while (top > 0 && !blocksPlayer(world, x, top - 1, z)) top--;
    if (street) {
      const id = getBlock(world, x, top - 1, z);
      if (id !== BLOCK_IDS.street && id !== BLOCK_IDS.paved) return null;
    }
    low = Math.min(low, top);
    high = Math.max(high, top);
  }
  return high - low <= PARKING_SLOPE ? high * PLATE_HEIGHT : null;
}

/** Every car of the map: parked, driven here or by another player. */
export class Fleet {
  private readonly cars = new Map<number, CarPlace>();
  /** Where each car was parked at first. */
  private readonly homes = new Map<number, CarPlace>();
  /** Broken cars and the seconds until their replacement comes (REQ-097). */
  private readonly wrecks = new Map<number, number>();
  /** Street spots whose ground was not known yet. */
  private waiting: ParkingSpot[] = [];

  constructor(private readonly world: VoxelWorld) {}

  /** Cars around the start point, on open even ground (loaded already). */
  parkAround(home: { x: number; y: number; z: number }, count = YARD_KINDS.length): void {
    let id = 0;
    for (let r = 16; r <= 72 && id < count; r += 4) {
      for (let a = 0; a < 24 && id < count; a++) {
        const angle = (a / 24) * Math.PI * 2;
        const x = Math.round(home.x + Math.sin(angle) * r);
        const z = Math.round(home.z + Math.cos(angle) * r);
        if ([...this.cars.values()].some((c) => Math.hypot(c.x - x, c.z - z) < LONGEST - 2)) continue;
        for (const yaw of [0, Math.PI / 2]) {
          const y = parkedHeight(this.world, { id, x, z, yaw }, false);
          if (typeof y !== 'number' || Math.abs(y - home.y) > 3) continue;
          this.park({ id, x, y, z, yaw, driver: null, damage: 0 });
          id++;
          break;
        }
      }
    }
  }

  /** Cars along the streets; they appear once their ground is loaded. */
  parkAt(spots: readonly ParkingSpot[]): void {
    this.waiting.push(...spots);
  }

  /** Park waiting cars within `radius` of (x, z) whose ground is loaded. */
  settle(x: number, z: number, radius: number): void {
    if (this.waiting.length === 0) return;
    this.waiting = this.waiting.filter((s) => {
      if (Math.hypot(s.x - x, s.z - z) > radius) return true;
      const y = parkedHeight(this.world, s, true);
      if (y === 'loading') return true;
      if (y !== null) this.park({ ...s, y, driver: null, damage: 0 });
      return false;
    });
  }

  get(id: number): CarPlace | undefined {
    return this.cars.get(id);
  }

  /** A new car at its spot, unless it is already known from elsewhere. */
  private park(car: CarPlace): void {
    this.homes.set(car.id, car);
    if (!this.cars.has(car.id) && !this.wrecks.has(car.id)) this.cars.set(car.id, car);
  }

  /**
   * A car's new place, from its driver or the server; returns true when
   * it just fell apart (REQ-097).
   */
  place(p: CarPlace): boolean {
    if (p.damage < WRECKED) {
      this.wrecks.delete(p.id);
      this.cars.set(p.id, { ...p });
      return false;
    }
    if (this.wrecks.has(p.id)) return false;
    this.cars.delete(p.id);
    this.wrecks.set(p.id, CAR_RESPAWN_SECONDS);
    return true;
  }

  /** Bring replacements for broken cars once their spot is free. */
  update(dt: number): void {
    for (const [id, left] of this.wrecks) {
      this.wrecks.set(id, left - dt);
      const home = this.homes.get(id);
      if (left > dt || !home) continue;
      if (this.within(home.x, home.z, LONGEST).some((c) => carOverlap(c, home) > 0)) continue;
      this.wrecks.delete(id);
      this.cars.set(id, home);
    }
  }

  /**
   * Take over the server's cars after a reconnect: those it does not
   * know are parked as at the start. The car `keep` is left alone.
   */
  sync(known: readonly CarPlace[], keep: number | null): void {
    for (const [id, home] of this.homes) if (id !== keep) this.cars.set(id, home);
    for (const c of known) if (c.id !== keep) this.place(c);
  }

  within(x: number, z: number, radius: number): CarPlace[] {
    return [...this.cars.values()].filter((c) => Math.hypot(c.x - x, c.z - z) <= radius);
  }

  /** Ids of the cars a point is inside of. */
  at(x: number, y: number, z: number): number[] {
    return this.within(x, z, LONGEST)
      .filter((c) => y >= c.y && y <= c.y + vehicleLook(c.id).spec.height && distanceToCar(c, x, z) <= 0)
      .map((c) => c.id);
  }

  /** The free car a player at (x, y, z) can get into, the nearest one. */
  reachable(x: number, y: number, z: number): CarPlace | null {
    let best: CarPlace | null = null;
    let bestD = ENTER_REACH;
    for (const c of this.within(x, z, LONGEST + ENTER_REACH)) {
      if (c.driver !== null || Math.abs(c.y - y) > PLAYER_HEIGHT) continue;
      const d = distanceToCar(c, x, z);
      if (d <= bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  /**
   * Keep a walking player out of the cars: the move to (x, z), or the
   * part of it that is free. Someone inside a car may walk out.
   */
  walkAround(from: { x: number; z: number }, to: { x: number; y: number; z: number }): { x: number; z: number } {
    const near = this.within(to.x, to.z, LONGEST).filter((c) => to.y < c.y + vehicleLook(c.id).spec.height && to.y + PLAYER_HEIGHT > c.y);
    const free = (x: number, z: number): boolean =>
      near.every((c) => {
        const d = distanceToCar(c, x, z);
        return d >= PLAYER_RADIUS || d >= distanceToCar(c, from.x, from.z);
      });
    if (free(to.x, to.z)) return { x: to.x, z: to.z };
    if (free(to.x, from.z)) return { x: to.x, z: from.z };
    if (free(from.x, to.z)) return { x: from.x, z: to.z };
    return { x: from.x, z: from.z };
  }

  /**
   * A car that drives into a player only pushes them out of its way, to
   * the nearer side (REQ-096); they are never hurt. Between the car and
   * a wall they stay and the car passes through.
   */
  pushAside(p: { x: number; y: number; z: number }): { x: number; z: number } {
    const at = { x: p.x, y: p.y, z: p.z };
    for (const c of this.within(p.x, p.z, LONGEST)) {
      if (c.driver === null || !carOverlapsPoint(c, at, PLAYER_RADIUS)) continue;
      const s = Math.sin(c.yaw);
      const k = Math.cos(c.yaw);
      const r = (at.x - c.x) * k - (at.z - c.z) * s;
      const move = (r < 0 ? -1 : 1) * (vehicleLook(c.id).spec.width / 2 + PLAYER_RADIUS + 0.05) - r;
      const x = at.x + move * k;
      const z = at.z - move * s;
      if (!bodyFits(this.world, x, at.y, z)) continue;
      at.x = x;
      at.z = z;
    }
    return { x: at.x, z: at.z };
  }
}
