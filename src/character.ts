/**
 * Teddy characters (REQ-056) and the camera behind them (REQ-057):
 * sizes, the animation pose of a moment and the camera position. Pure
 * functions; src/render/teddy.ts draws them.
 */

import { blocksMovement } from './map/blocks.ts';
import { type VoxelWorld } from './map/model.ts';
import { raycastBlock } from './map/raycast.ts';
import { METERS_PER_STUD, PLATE_HEIGHT } from './map/scale.ts';
import { PLAYER_HEIGHT, WALK_SPEED } from './player.ts';

/** Teddy size: toy-figure height (REQ-027), about two studs wide. */
export const TEDDY_HEIGHT = PLAYER_HEIGHT;
export const TEDDY_WIDTH = 2;

/** What the animation needs to know about a character. */
export interface MotionState {
  /** Horizontal speed, studs per second. */
  speed: number;
  onGround: boolean;
  /** Vertical speed, units per second (up is positive). */
  vy: number;
}

/** Joint angles (radians, forward swing positive) and the body bob. */
export interface TeddyPose {
  armL: number;
  armR: number;
  legL: number;
  legR: number;
  /** Arms raised sideways (jumping), 0..1. */
  armsUp: number;
  /** Up and down offset of the body, units. */
  bob: number;
}

/** Seconds in the air before the jump pose shows (steps flicker shorter). */
const AIR_DELAY = 0.18;

/**
 * Steadies the motion the animation sees (REQ-056 fix): walking up a
 * step leaves the ground for a frame or two, and per-frame speed jitters,
 * which made the arms flap up and down. The jump pose waits for a short
 * time in the air, and the speed is smoothed.
 */
export class MotionFilter {
  private air = 0;
  private speed = 0;

  update(raw: MotionState, dt: number): MotionState {
    this.air = raw.onGround ? 0 : this.air + dt;
    const k = 1 - Math.exp(-dt * 10);
    this.speed += (raw.speed - this.speed) * k;
    return { speed: this.speed, onGround: this.air < AIR_DELAY, vy: raw.vy };
  }
}

/** Walk cycle phase advance per stud walked: a full cycle per ~2.2 m. */
const STRIDE = (Math.PI * 2) / 6;
/** At most 2.2 full arm and leg cycles per second, even when running. */
const MAX_PHASE_SPEED = Math.PI * 2 * 2.2;
/** Largest leg swing at running speed. */
const MAX_SWING = 0.9;

/**
 * Advance the walk phase by the distance walked in `dt` seconds; standing
 * still lets it settle so the legs come together.
 */
export function advancePhase(phase: number, state: MotionState, dt: number): number {
  return (phase + Math.min(state.speed * STRIDE, MAX_PHASE_SPEED) * dt) % (Math.PI * 2);
}

/**
 * The pose at walk phase `phase` and time `t` (seconds): breathing while
 * standing, arms and legs swinging in opposition while walking (wider
 * when running), arms up while in the air.
 */
export function teddyPose(state: MotionState, phase: number, t: number): TeddyPose {
  if (!state.onGround) {
    const up = Math.min(1, 0.6 + Math.abs(state.vy) / 40);
    return { armL: -0.3, armR: -0.3, legL: 0.35, legR: -0.2, armsUp: up, bob: 0 };
  }
  const moving = Math.min(1, state.speed / WALK_SPEED);
  if (moving < 0.05) {
    // Breathing: a slow, small rise and fall.
    return { armL: 0, armR: 0, legL: 0, legR: 0, armsUp: 0, bob: Math.sin(t * 2.2) * 0.04 };
  }
  const swing = Math.min(MAX_SWING, 0.5 * moving + 0.15 * Math.max(0, state.speed / WALK_SPEED - 1));
  const s = Math.sin(phase);
  return {
    armL: -s * swing * 0.8,
    armR: s * swing * 0.8,
    legL: s * swing,
    legR: -s * swing,
    armsUp: 0,
    bob: Math.abs(Math.cos(phase)) * 0.12 * moving,
  };
}

/** Camera distance behind the character: about 6 m (the teddy fills about a third of the screen height). */
export const BEHIND_DISTANCE = 6 / METERS_PER_STUD;
/** Camera height above the eyes in the view from behind. */
export const BEHIND_RISE = 2.5;
/** Room kept between the camera and a brick behind it. */
const WALL_GAP = 0.6;

/**
 * Camera position behind the character (REQ-057): from the eyes back
 * along the view direction and a little up, closer when a brick is in
 * between. Returns the position and its distance from the eyes.
 */
export function behindCamera(
  world: VoxelWorld,
  eye: readonly [number, number, number],
  forward: readonly [number, number, number],
): { position: [number, number, number]; distance: number } {
  const len = Math.hypot(forward[0], forward[1], forward[2]) || 1;
  const back: [number, number, number] = [
    -forward[0] / len,
    -forward[1] / len + BEHIND_RISE / BEHIND_DISTANCE,
    -forward[2] / len,
  ];
  const bl = Math.hypot(back[0], back[1], back[2]);
  const dir: [number, number, number] = [back[0] / bl, back[1] / bl, back[2] / bl];
  // Leaves and water do not push the camera in (REQ-048).
  const hit = raycastBlock(world, eye, dir, BEHIND_DISTANCE + WALL_GAP, PLATE_HEIGHT, blocksMovement);
  const distance = Math.max(0, Math.min(BEHIND_DISTANCE, (hit ? hit.distance : Infinity) - WALL_GAP));
  return {
    position: [eye[0] + dir[0] * distance, eye[1] + dir[1] * distance, eye[2] + dir[2] * distance],
    distance,
  };
}

export type CameraMode = 'first' | 'behind';

export function nextCameraMode(mode: CameraMode): CameraMode {
  return mode === 'first' ? 'behind' : 'first';
}
