/**
 * Player physics against the voxel grid (REQ-024): an axis-aligned box
 * that falls under gravity, jumps, and collides with solid voxels on all
 * three axes. Pure and deterministic so it can be unit-tested.
 */

import { isSolid } from './map/blocks.ts';
import { getBlock, type VoxelWorld } from './map/model.ts';

/** Half the player's width, in blocks. */
export const PLAYER_RADIUS = 0.35;
/** Player body height, in blocks. */
export const PLAYER_HEIGHT = 1.8;
/** Camera height above the feet, in blocks. */
export const EYE_HEIGHT = 1.7;
/** Horizontal walking speed in blocks per second. */
export const WALK_SPEED = 4.3;
/** Downward acceleration in blocks per second squared (proposed). */
export const GRAVITY = 28;
/** Initial upward speed of a jump in blocks per second (proposed). */
export const JUMP_SPEED = 8.5;
/** Maximum falling speed in blocks per second. */
export const TERMINAL_SPEED = 50;
/** Longest physics substep; keeps every axis move below one block. */
const MAX_STEP = 1 / 60;
/** Gap kept between the player and a touched face. */
const EPSILON = 1e-4;

export interface PlayerState {
  /** Feet center position. */
  x: number;
  y: number;
  z: number;
  /** Vertical velocity in blocks per second. */
  vy: number;
  onGround: boolean;
}

export interface PlayerInput {
  /** Desired horizontal velocity in blocks per second. */
  vx: number;
  vz: number;
  /** Jump if currently standing. */
  jump: boolean;
}

export function createPlayer(x: number, y: number, z: number): PlayerState {
  return { x, y, z, vy: 0, onGround: false };
}

/**
 * Solid for collision: solid voxels, plus everything outside the map
 * sideways or below it (an invisible boundary). Above the map is open.
 */
export function blocksPlayer(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
): boolean {
  if (y >= world.height) return false;
  if (y < 0) return true;
  const hx = world.sizeX / 2;
  const hz = world.sizeZ / 2;
  if (x < -hx || x >= hx || z < -hz || z >= hz) return true;
  return isSolid(getBlock(world, x, y, z));
}

interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

function playerBox(x: number, y: number, z: number): Box {
  return {
    minX: x - PLAYER_RADIUS,
    maxX: x + PLAYER_RADIUS,
    minY: y,
    maxY: y + PLAYER_HEIGHT,
    minZ: z - PLAYER_RADIUS,
    maxZ: z + PLAYER_RADIUS,
  };
}

/** Integer cells a box overlaps (exclusive upper faces). */
function cellRange(min: number, max: number): [number, number] {
  return [Math.floor(min), Math.ceil(max) - 1];
}

function overlapsSolid(world: VoxelWorld, b: Box): boolean {
  const [x0, x1] = cellRange(b.minX, b.maxX);
  const [y0, y1] = cellRange(b.minY, b.maxY);
  const [z0, z1] = cellRange(b.minZ, b.maxZ);
  for (let y = y0; y <= y1; y++) {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if (blocksPlayer(world, x, y, z)) return true;
      }
    }
  }
  return false;
}

type Axis = 'x' | 'y' | 'z';

/**
 * Move along one axis by `delta` (|delta| < 1). On contact the player is
 * placed flush against the face it hit. Returns true if it was blocked.
 */
function moveAxis(
  world: VoxelWorld,
  s: PlayerState,
  axis: Axis,
  delta: number,
): boolean {
  if (delta === 0) return false;
  const start = s[axis];
  s[axis] = start + delta;
  if (!overlapsSolid(world, playerBox(s.x, s.y, s.z))) return false;
  if (axis === 'y') {
    s.y =
      delta > 0
        ? Math.ceil(start + PLAYER_HEIGHT) - PLAYER_HEIGHT - EPSILON
        : Math.floor(start + delta) + 1;
    // Never end up deeper than where we started.
    if (delta < 0 && s.y > start) s.y = start;
  } else {
    s[axis] =
      delta > 0
        ? Math.ceil(start + PLAYER_RADIUS) - PLAYER_RADIUS - EPSILON
        : Math.floor(start - PLAYER_RADIUS) + PLAYER_RADIUS + EPSILON;
  }
  // Safety net for edge cases (e.g., a block appeared inside the body).
  if (overlapsSolid(world, playerBox(s.x, s.y, s.z))) s[axis] = start;
  return true;
}

function substep(
  world: VoxelWorld,
  s: PlayerState,
  input: PlayerInput,
  dt: number,
): void {
  if (input.jump && s.onGround) {
    s.vy = JUMP_SPEED;
    s.onGround = false;
  }
  s.vy = Math.max(-TERMINAL_SPEED, s.vy - GRAVITY * dt);
  moveAxis(world, s, 'x', input.vx * dt);
  moveAxis(world, s, 'z', input.vz * dt);
  const dy = s.vy * dt;
  const hitY = moveAxis(world, s, 'y', dy);
  if (hitY) {
    s.onGround = dy < 0;
    s.vy = 0;
  } else {
    s.onGround = false;
  }
}

/** Advance the player by dt seconds; returns a new state. */
export function stepPlayer(
  world: VoxelWorld,
  state: PlayerState,
  input: PlayerInput,
  dt: number,
): PlayerState {
  const s = { ...state };
  // Cap huge frame gaps (e.g., a backgrounded tab) to avoid tunneling.
  let remaining = Math.min(dt, 0.25);
  while (remaining > 1e-9) {
    const h = Math.min(MAX_STEP, remaining);
    substep(world, s, input, h);
    remaining -= h;
  }
  return s;
}
