/**
 * Player physics against the voxel grid (REQ-024): an axis-aligned box
 * that falls under gravity, jumps, and collides with solid voxels on all
 * three axes. Pure and deterministic so it can be unit-tested.
 *
 * Positions are in world units (studs); grid voxels are 1 stud wide and
 * deep and one plate (PLATE_HEIGHT) high (REQ-026/REQ-028). The body has toy-figure dimensions
 * (REQ-027).
 */

import { BLOCK_IDS, blocksMovement } from './map/blocks.ts';
import { getBlock, hasColumn, inGrid, type VoxelWorld } from './map/model.ts';
import { BRICK_HEIGHT, METERS_PER_STUD, PLATE_HEIGHT } from './map/scale.ts';

/** Half the player's width: 1.5 studs wide, fits a 2-stud gap. */
export const PLAYER_RADIUS = 0.75;
/** Player body height: a figure 4 bricks tall. */
export const PLAYER_HEIGHT = 4 * BRICK_HEIGHT;
/** Camera height above the feet: about 3.5 bricks. */
export const EYE_HEIGHT = 3.5 * BRICK_HEIGHT;
/** Horizontal walking speed: 4.3 m/s at figure scale, in studs/s. */
export const WALK_SPEED = 4.3 / METERS_PER_STUD;
/**
 * Running speed (REQ-046, proposed 9 m/s at figure scale): Shift on the
 * keyboard; a touch stick or gamepad stick reaches it at full push.
 */
export const RUN_SPEED = 9 / METERS_PER_STUD;

/** Top speed for the input in use: analog sticks always scale up to running. */
export function topSpeed(analog: boolean, run: boolean): number {
  return analog || run ? RUN_SPEED : WALK_SPEED;
}

/**
 * Horizontal velocity from walk input relative to the view yaw. Input
 * longer than 1 (keyboard diagonals) is normalized; shorter input (a
 * touch stick pushed part way, REQ-034) walks proportionally slower.
 */
export function walkVelocity(
  mx: number,
  mz: number,
  yaw: number,
  speed = WALK_SPEED,
): { vx: number; vz: number } {
  const len = Math.hypot(mx, mz);
  if (len === 0) return { vx: 0, vz: 0 };
  const k = speed / Math.max(1, len);
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  return { vx: (fx * mz + fz * mx) * k, vz: (fz * mz - fx * mx) * k };
}
/** Downward acceleration: 28 m/s² at figure scale (proposed, gamey). */
export const GRAVITY = 28 / METERS_PER_STUD;
/** Jump peak: clears one brick but not two (proposed 1.4 bricks). */
export const JUMP_HEIGHT = 1.4 * BRICK_HEIGHT;
/** Initial upward speed reaching JUMP_HEIGHT. */
export const JUMP_SPEED = Math.sqrt(2 * GRAVITY * JUMP_HEIGHT);
/**
 * Running jump peak (REQ-081, owner request 2026-12-13): clears a wall
 * two bricks high but not three (proposed 2.4 bricks).
 */
export const RUN_JUMP_HEIGHT = 2.4 * BRICK_HEIGHT;
export const RUN_JUMP_SPEED = Math.sqrt(2 * GRAVITY * RUN_JUMP_HEIGHT);
/**
 * Horizontal speed from which a jump counts as running: clearly above
 * walking (Shift, or a stick pushed far), REQ-081.
 */
export const RUN_JUMP_FROM = 1.25 * WALK_SPEED;

/** Jump speed for the horizontal speed at take-off (REQ-081). */
export function jumpSpeed(vx: number, vz: number): number {
  return Math.hypot(vx, vz) >= RUN_JUMP_FROM ? RUN_JUMP_SPEED : JUMP_SPEED;
}
/** Maximum falling speed in studs per second. */
export const TERMINAL_SPEED = 60;
/**
 * Longest physics substep; keeps every axis move below one plate layer
 * (60 / 240 = 0.25 < 0.4).
 */
const MAX_STEP = 1 / 240;
/** Highest step climbed by walking: one brick, three plates (REQ-024). */
export const STEP_PLATES = 3;
/** In the Duplo surroundings: one Duplo brick, six plates (REQ-038). */
export const DUPLO_STEP_PLATES = 6;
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
 * Solid for collision, in voxel coordinates: solid voxels, plus everything
 * outside the map sideways or below it (an invisible boundary). Above the
 * map is open. Outside the grid, loaded surroundings (REQ-038) are solid
 * up to their cell tops.
 */
export function blocksPlayer(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
): boolean {
  if (y < 0) return true;
  // Outside the grid: Duplo chunks near the player (REQ-040), else the
  // Duplo cell tops (REQ-038), else an invisible boundary.
  if (!inGrid(world, x, z) && !hasColumn(world, x, z)) {
    const top = world.outside?.(x, z) ?? null;
    return top === null || y < top;
  }
  if (y >= world.height) return false;
  return blocksMovement(getBlock(world, x, y, z));
}

/**
 * Lift a player whose feet are inside solid blocks onto them, for example
 * when snow plates (REQ-071) are laid where the player stands at the
 * start. Returns the player unchanged when the feet are free.
 */
export function liftOutOfBlocks(world: VoxelWorld, p: PlayerState): PlayerState {
  const e = 1e-3;
  const x0 = Math.floor(p.x - PLAYER_RADIUS + e);
  const x1 = Math.floor(p.x + PLAYER_RADIUS - e);
  const z0 = Math.floor(p.z - PLAYER_RADIUS + e);
  const z1 = Math.floor(p.z + PLAYER_RADIUS - e);
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) if (!inGrid(world, x, z)) return p;
  // Feet inside a block anywhere under the body: up a layer at a time.
  const feetBlocked = (layer: number): boolean => {
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) if (blocksPlayer(world, x, layer, z)) return true;
    }
    return false;
  };
  let layer = Math.floor(p.y / PLATE_HEIGHT + 1e-6);
  if (layer < 0 || !feetBlocked(layer)) return p;
  while (layer < world.height && feetBlocked(layer)) layer++;
  return createPlayer(p.x, layer * PLATE_HEIGHT, p.z);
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

/**
 * Integer cells a box overlaps (exclusive upper faces). A tiny tolerance
 * keeps float rounding at brick multiples (e.g., 23 * 1.2) from counting
 * a touching face as overlap.
 */
function cellRange(min: number, max: number): [number, number] {
  return [Math.floor(min + 1e-6), Math.ceil(max - 1e-6) - 1];
}

function overlapsSolid(world: VoxelWorld, b: Box): boolean {
  const [x0, x1] = cellRange(b.minX, b.maxX);
  const [y0, y1] = cellRange(b.minY / PLATE_HEIGHT, b.maxY / PLATE_HEIGHT);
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

/** Whether a player standing at (x, y, z) has room for the whole body. */
export function bodyFits(world: VoxelWorld, x: number, y: number, z: number): boolean {
  return !overlapsSolid(world, playerBox(x, y, z));
}

type Axis = 'x' | 'y' | 'z';

/**
 * Move along one axis by `delta` (less than one voxel). On contact the player is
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
    const h = PLATE_HEIGHT;
    s.y =
      delta > 0
        ? Math.ceil((start + PLAYER_HEIGHT) / h) * h - PLAYER_HEIGHT - EPSILON
        : (Math.floor((start + delta) / h) + 1) * h;
    // Landing may lift the player by float noise, never by a real step.
    if (delta < 0 && s.y > start + 1e-3) s.y = start;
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

/**
 * After a horizontal move was blocked while standing, try climbing a step
 * of up to STEP_PLATES plates (DUPLO_STEP_PLATES in the surroundings):
 * lift the body onto the next plate layers and redo the move. Fails (state unchanged) if the step is higher or the
 * lifted body would hit anything, e.g. a low ceiling.
 */
function tryStepUp(
  world: VoxelWorld,
  s: PlayerState,
  axis: 'x' | 'z',
  delta: number,
): boolean {
  const h = PLATE_HEIGHT;
  const startY = s.y;
  const start = s[axis];
  const base = Math.round(startY / h);
  // Duplo steps where the body reaches out of the toy-brick grid.
  const reach = PLAYER_RADIUS + 1;
  const duplo =
    world.outside !== undefined &&
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].some(
      ([dx, dz]) => !inGrid(world, Math.floor(s.x + dx! * reach), Math.floor(s.z + dz! * reach)),
    );
  const maxStep = duplo ? DUPLO_STEP_PLATES : STEP_PLATES;
  for (let k = 1; k <= maxStep; k++) {
    const y = (base + k) * h;
    // Head room above the current spot, then room at the new spot.
    if (overlapsSolid(world, playerBox(s.x, y, s.z))) return false;
    s[axis] = start + delta;
    if (!overlapsSolid(world, playerBox(s.x, y, s.z))) {
      s.y = y;
      return true;
    }
    s[axis] = start;
  }
  return false;
}

function substep(
  world: VoxelWorld,
  s: PlayerState,
  input: PlayerInput,
  dt: number,
): void {
  if (input.jump && s.onGround) {
    s.vy = jumpSpeed(input.vx, input.vz);
    s.onGround = false;
  }
  s.vy = Math.max(-TERMINAL_SPEED, s.vy - GRAVITY * dt);
  for (const axis of ['x', 'z'] as const) {
    const delta = (axis === 'x' ? input.vx : input.vz) * dt;
    const before = s[axis];
    if (moveAxis(world, s, axis, delta) && s.onGround) {
      // Undo the flush slide and try climbing a low step instead.
      const flush = s[axis];
      s[axis] = before;
      if (!tryStepUp(world, s, axis, delta)) s[axis] = flush;
    }
  }
  const dy = s.vy * dt;
  const hitY = moveAxis(world, s, 'y', dy);
  if (hitY) {
    s.onGround = dy < 0;
    s.vy = 0;
  } else {
    s.onGround = false;
  }
}

/** Walking speed factor while wading through water (REQ-039, proposed). */
export const WADE_FACTOR = 0.5;

/** Whether the player's feet are in water (REQ-039). */
export function inWater(world: VoxelWorld, s: PlayerState): boolean {
  const x = Math.floor(s.x);
  const z = Math.floor(s.z);
  if (!inGrid(world, x, z) && !hasColumn(world, x, z)) return world.outsideWater?.(x, z) ?? false;
  return getBlock(world, x, Math.floor(s.y / PLATE_HEIGHT + 1e-6), z) === BLOCK_IDS.water;
}

/** Walking speed factor inside bushes and tree crowns (REQ-048, proposed). */
export const LEAVES_FACTOR = 0.5;

/**
 * Walking speed factor in snow plates (REQ-078, proposed): a little
 * slower than open ground (owner request 2026-12-13: snow slowed too
 * much at 0.35).
 */
export const SNOW_FACTOR = 0.75;

/** Whether the player's body touches leaf bricks (REQ-048). */
export function inLeaves(world: VoxelWorld, s: PlayerState): boolean {
  return touches(world, s, BLOCK_IDS.leaves);
}

/** Whether the player's body touches snow plates (REQ-078). */
export function inSnow(world: VoxelWorld, s: PlayerState): boolean {
  return touches(world, s, BLOCK_IDS.snow);
}

function touches(world: VoxelWorld, s: PlayerState, id: number): boolean {
  const b = playerBox(s.x, s.y, s.z);
  const [x0, x1] = cellRange(b.minX, b.maxX);
  const [y0, y1] = cellRange(b.minY / PLATE_HEIGHT, b.maxY / PLATE_HEIGHT);
  const [z0, z1] = cellRange(b.minZ, b.maxZ);
  for (let y = y0; y <= y1; y++) {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) if (getBlock(world, x, y, z) === id) return true;
    }
  }
  return false;
}

/** Advance the player by dt seconds; returns a new state. */
export function stepPlayer(
  world: VoxelWorld,
  state: PlayerState,
  input: PlayerInput,
  dt: number,
): PlayerState {
  const s = { ...state };
  // Slower when wading (REQ-039) and inside leaves (REQ-048).
  const slow =
    (inWater(world, s) ? WADE_FACTOR : 1) *
    (inLeaves(world, s) ? LEAVES_FACTOR : 1) *
    (inSnow(world, s) ? SNOW_FACTOR : 1);
  if (slow < 1) input = { ...input, vx: input.vx * slow, vz: input.vz * slow };
  // Cap huge frame gaps (e.g., a backgrounded tab) to avoid tunneling.
  let remaining = Math.min(dt, 0.25);
  while (remaining > 1e-9) {
    const h = Math.min(MAX_STEP, remaining);
    substep(world, s, input, h);
    remaining -= h;
  }
  return s;
}

/** Whether a piece (grid cells and plate layers) overlaps the body. */
export function pieceOverlapsPlayer(
  s: PlayerState,
  piece: { x: number; y: number; z: number; w: number; h: number; d: number },
): boolean {
  const b = playerBox(s.x, s.y, s.z);
  const minY = piece.y * PLATE_HEIGHT;
  const maxY = (piece.y + piece.h) * PLATE_HEIGHT;
  return (
    b.minX < piece.x + piece.w &&
    b.maxX > piece.x &&
    b.minZ < piece.z + piece.d &&
    b.maxZ > piece.z &&
    b.minY < maxY - 1e-6 &&
    b.maxY > minY + 1e-6
  );
}
