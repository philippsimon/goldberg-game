/**
 * Water bombs and snowballs (REQ-062, REQ-063): thrown along the view in
 * an arc, they burst on the first brick or teddy they reach. Pure logic;
 * src/render/splash.ts draws them.
 */

import { TEDDY_HEIGHT, TEDDY_WIDTH } from './character.ts';
import { AIR, blocksMovement, isSlope } from './map/blocks.ts';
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
 */
export function stepProjectile(p: Projectile, dt: number, world: VoxelWorld, targets: readonly Target[]): Burst | null {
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
    if (blocksMovement(cell)) return { kind: 'block', x: p.x, y: p.y, z: p.z, air: before };
    if (p.age >= MAX_FLIGHT || p.y < -10) return { kind: 'gone', x: p.x, y: p.y, z: p.z };
  }
  return null;
}

/** Plates a tile may fall from a wall hit down to the ground (proposed). */
export const MAX_TILE_DROP = 12;

/**
 * Where the tile of a burst stays (REQ-066): the air cell the throw came
 * from, dropped onto the surface below it; null when the drop is too far
 * or the surface is not a flat top (a slope, water).
 */
export function tileCell(world: VoxelWorld, air: readonly number[]): [number, number, number] | null {
  const x = Math.floor(air[0]!);
  const z = Math.floor(air[2]!);
  let y = Math.floor(air[1]! / PLATE_HEIGHT);
  if (getBlock(world, x, y, z) !== AIR) return null;
  for (let fall = 0; fall <= MAX_TILE_DROP; fall++, y--) {
    if (y <= 0) return null;
    const below = getBlock(world, x, y - 1, z);
    if (below === AIR) continue;
    // Not on slopes, water, leaves or another tile's gap.
    if (isSlope(below) || !blocksMovement(below)) return null;
    return [x, y, z];
  }
  return null;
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
