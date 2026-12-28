/**
 * Water bombs and snowballs (REQ-062, REQ-063): thrown along the view in
 * an arc, they burst on the first brick or teddy they reach. Pure logic;
 * src/render/splash.ts draws them.
 */

import { TEDDY_HEIGHT, TEDDY_WIDTH } from './character.ts';
import { AIR, BLOCK_IDS, blocksMovement, isSlope } from './map/blocks.ts';
import type { Season } from './season.ts';
import { getBlock, type VoxelWorld } from './map/model.ts';
import { METERS_PER_STUD, PLATE_HEIGHT } from './map/scale.ts';

/** Throw speed: about 14 m/s (a child's throw, proposed). */
export const THROW_SPEED = 14 / METERS_PER_STUD;
/** Gravity on a throwable, lighter than the player's for a longer arc. */
export const THROW_GRAVITY = 9.81 / METERS_PER_STUD;
/** Seconds between throws (about twice a second, REQ-062 proposed). */
export const THROW_COOLDOWN = 0.5;
/** Seconds a throwable flies at most before it vanishes. */
export const MAX_FLIGHT = 4;
/** Radius of a throwable, for hitting a teddy. */
export const BALL_RADIUS = 0.45;

export interface Projectile {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
}

/** A teddy that can be hit: foot position. */
export interface Target {
  id: number;
  x: number;
  y: number;
  z: number;
}

export type Burst =
  | { kind: 'block'; x: number; y: number; z: number; /** Last point in the air. */ air: [number, number, number] }
  | { kind: 'gone'; x: number; y: number; z: number }
  | { kind: 'player'; id: number; x: number; y: number; z: number };

/** A throwable leaving from in front of the eyes along the view. */
export function launch(eye: readonly number[], forward: readonly number[]): Projectile {
  const len = Math.hypot(forward[0]!, forward[1]!, forward[2]!) || 1;
  const f = [forward[0]! / len, forward[1]! / len, forward[2]! / len];
  // A little upward so a level throw still flies a while.
  const up = 0.12;
  return {
    x: eye[0]! + f[0]! * 1.2,
    y: eye[1]! + f[1]! * 1.2 - 0.3,
    z: eye[2]! + f[2]! * 1.2,
    vx: f[0]! * THROW_SPEED,
    vy: (f[1]! + up) * THROW_SPEED,
    vz: f[2]! * THROW_SPEED,
    age: 0,
  };
}

/** Whether a point lies inside a teddy's body (a rounded column). */
export function hitsTeddy(x: number, y: number, z: number, t: Target): boolean {
  const r = TEDDY_WIDTH / 2 + BALL_RADIUS;
  return Math.hypot(x - t.x, z - t.z) <= r && y >= t.y - BALL_RADIUS && y <= t.y + TEDDY_HEIGHT + BALL_RADIUS;
}

/**
 * Move a throwable by `dt` seconds in small steps; returns where it
 * burst, or null while it flies on. `p` is updated in place.
 * `inTheWay` adds things besides bricks and teddies, such as cars.
 */
export function stepProjectile(
  p: Projectile,
  dt: number,
  world: VoxelWorld,
  targets: readonly Target[],
  inTheWay?: (x: number, y: number, z: number) => boolean,
): Burst | null {
  const steps = Math.max(1, Math.ceil((Math.hypot(p.vx, p.vy, p.vz) * dt) / 0.25));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    const before: [number, number, number] = [p.x, p.y, p.z];
    p.vy -= THROW_GRAVITY * h;
    p.x += p.vx * h;
    p.y += p.vy * h;
    p.z += p.vz * h;
    p.age += h;
    for (const t of targets) {
      if (hitsTeddy(p.x, p.y, p.z, t)) return { kind: 'player', id: t.id, x: p.x, y: p.y, z: p.z };
    }
    const cell = getBlock(world, Math.floor(p.x), Math.floor(p.y / PLATE_HEIGHT), Math.floor(p.z));
    if (stopsThrow(cell) || inTheWay?.(p.x, p.y, p.z)) return { kind: 'block', x: p.x, y: p.y, z: p.z, air: before };
    if (p.age >= MAX_FLIGHT || p.y < -10) return { kind: 'gone', x: p.x, y: p.y, z: p.z };
  }
  return null;
}

/** Most water cells a spreading water tile looks through (a big puddle). */
const MAX_SPREAD = 400;
/** Largest step a snow pile keeps to a neighbour, in plates (REQ-066). */
export const SNOW_STEP = 2;

const SIDES: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Fall from an air cell to the cell above the surface below; null if none. */
function drop(world: VoxelWorld, x: number, y: number, z: number): [number, number, number] | null {
  if (getBlock(world, x, y, z) !== AIR) return null;
  while (y > 0 && getBlock(world, x, y - 1, z) === AIR) y--;
  return y > 0 ? [x, y, z] : null;
}

/**
 * Whether a throw bursts on this block: everything solid, and bushes and
 * tree crowns too (owner request 2026-12-13); water lets it through.
 */
export function stopsThrow(id: number): boolean {
  // Leaves and snow plates are walked through but stop throws.
  return blocksMovement(id) || id === BLOCK_IDS.leaves || id === BLOCK_IDS.snow;
}

/** Whether a tile can lie on this block: a flat top, leaves included. */
function holds(id: number): boolean {
  return !isSlope(id) && stopsThrow(id);
}

/** Water landing on water flows to the nearest free spot beside it. */
function spreadWater(world: VoxelWorld, x: number, layer: number, z: number): [number, number, number] | null {
  const seen = new Set<string>([`${x},${z}`]);
  const queue: Array<[number, number]> = [[x, z]];
  for (let i = 0; i < queue.length && seen.size < MAX_SPREAD; i++) {
    const [cx, cz] = queue[i]!;
    for (const [dx, dz] of SIDES) {
      const nx = cx + dx;
      const nz = cz + dz;
      const key = `${nx},${nz}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const id = getBlock(world, nx, layer, nz);
      if (id === BLOCK_IDS.water) {
        queue.push([nx, nz]);
      } else if (id === AIR) {
        // Free beside the puddle: flow there, and down over an edge.
        const r = drop(world, nx, layer, nz);
        if (r && holds(getBlock(world, r[0], r[1] - 1, r[2]))) return r;
      }
    }
  }
  return null;
}

/** A snow plate slides to the lowest neighbour while the step is too big. */
function settleSnow(world: VoxelWorld, cell: [number, number, number]): [number, number, number] {
  let c = cell;
  for (let moves = 0; moves < 64; moves++) {
    let best: [number, number, number] | null = null;
    for (const [dx, dz] of SIDES) {
      const r = drop(world, c[0] + dx, c[1], c[2] + dz);
      if (!r || !holds(getBlock(world, r[0], r[1] - 1, r[2]))) continue;
      // The plate would make this column c[1] + 1 high; the neighbour is r[1].
      if (c[1] + 1 - r[1] > SNOW_STEP && (!best || r[1] < best[1])) best = r;
    }
    if (!best) break;
    c = best;
  }
  return c;
}

/**
 * Where the tile of a burst stays (REQ-066): the air cell the throw came
 * from, fallen onto the surface below it (a wall hit falls to the
 * ground). Water on water spreads to the nearest free spot; snow slides
 * off a pile with steps above SNOW_STEP. Null where nothing can lie
 * (slopes, nothing below). A hit on a bush or a tree crown from above
 * stays on top of it; one from the side falls beside it to the ground.
 */
export function tileCell(world: VoxelWorld, air: readonly number[], kind: Season = 'summer'): [number, number, number] | null {
  const x = Math.floor(air[0]!);
  const z = Math.floor(air[2]!);
  let y = Math.floor(air[1]! / PLATE_HEIGHT);
  // Throws fly through water: one that ends inside a puddle lands on it.
  while (getBlock(world, x, y, z) === BLOCK_IDS.water) y++;
  const c = drop(world, x, y, z);
  if (!c) return null;
  const below = getBlock(world, c[0], c[1] - 1, c[2]);
  if (kind === 'summer' && below === BLOCK_IDS.water) return spreadWater(world, c[0], c[1] - 1, c[2]);
  if (!holds(below)) return null;
  return kind === 'winter' ? settleSnow(world, c) : c;
}

/** Keeps throws apart in time (REQ-062). */
export class ThrowTimer {
  private wait = 0;

  /** Whether a throw may start now; starts the pause if so. */
  tryThrow(): boolean {
    if (this.wait > 0) return false;
    this.wait = THROW_COOLDOWN;
    return true;
  }

  update(dt: number): void {
    this.wait = Math.max(0, this.wait - dt);
  }
}
