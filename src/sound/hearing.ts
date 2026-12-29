/**
 * How sounds reach the player (REQ-106): quieter with distance, from the
 * right side, and not the same one many times at once. Pure logic.
 */

/** Farther sounds (studs) are not heard: about 50 m (proposed). */
export const HEARING_RANGE = 140;
/** Studs to the side at which a sound is fully left or right. */
const SIDE = 40;
/** Never only in one ear. */
const MAX_PAN = 0.8;

export interface Place {
  x: number;
  z: number;
}

/** Where the player is and which way the picture looks. */
export interface Listener extends Place {
  yaw: number;
}

export interface Heard {
  gain: number;
  /** -1 left to 1 right. */
  pan: number;
}

/** How a sound at `at` is heard, or null when it is too far away. */
export function hearing(listener: Listener, at: Place): Heard | null {
  const dx = at.x - listener.x;
  const dz = at.z - listener.z;
  const near = 1 - Math.hypot(dx, dz) / HEARING_RANGE;
  if (near <= 0) return null;
  const right = dx * Math.cos(listener.yaw) - dz * Math.sin(listener.yaw);
  return { gain: near * near, pan: Math.max(-1, Math.min(1, right / SIDE)) * MAX_PAN };
}

/** Keeps the same sound from starting again too soon. */
export class Pauses {
  private readonly until = new Map<string, number>();

  /** Whether `key` may sound at time `now`; if so it then pauses. */
  take(key: string, now: number, pause: number): boolean {
    if (now < (this.until.get(key) ?? 0)) return false;
    // Keys hold car ids: forget those that are over.
    if (this.until.size > 200) for (const [k, t] of this.until) if (t <= now) this.until.delete(k);
    this.until.set(key, now + pause);
    return true;
  }
}
