/**
 * What the special vehicles can do (REQ-101): the tank shoots, the fire
 * engine sprays water, and the police car throws farther and more often
 * than a player on foot. Always towards the front, as the player sees
 * only the car from above. Pure logic; numbers are proposed.
 */

import type { CarPlace } from './cars.ts';
import { METERS_PER_STUD } from './map/scale.ts';
import type { Projectile } from './throwing.ts';
import { vehicleLook } from './vehicles.ts';

/** 'shell' makes holes, 'spray' is a water jet, 'balls' the season's throws. */
export type Gear = 'shell' | 'spray' | 'balls';

interface GearSpec {
  /** Seconds between two shots, drops or throws while held down. */
  pause: number;
  /** Speed, and the upward share of it for one shot after the other. */
  speed: number;
  up: readonly number[];
  /** Where it leaves the vehicle: studs forward, units above its foot. */
  forward: number;
  height: number;
  /** For the hint next to the speed. */
  label: string;
}

export const GEAR: Record<Gear, GearSpec> = {
  // The start is inside the barrel, so a wall touching it is hit too.
  shell: { pause: 1.2, speed: 21 / METERS_PER_STUD, up: [0], forward: 5, height: 3.15, label: 'Schießen / shoot' },
  spray: { pause: 0.055, speed: 13 / METERS_PER_STUD, up: [0.3, 0.27, 0.33], forward: 7.6, height: 2.9, label: 'Spritzen / spray' },
  balls: { pause: 0.18, speed: 24 / METERS_PER_STUD, up: [0.02, 0.14, 0.08], forward: 2, height: 5, label: 'Werfen / throw' },
};

/** Sideways share of one throw after the other: a narrow fan. */
const FAN: Record<Gear, readonly number[]> = { shell: [0], spray: [0, 0.03, -0.03, 0.015, -0.015], balls: [0, 0.07, -0.07] };

export function gearOf(id: number): Gear | null {
  return vehicleLook(id).spec.gear ?? null;
}

/** The `n`th shot of a vehicle driving with the given velocity. */
export function shoot(car: Pick<CarPlace, 'x' | 'y' | 'z' | 'yaw'>, gear: Gear, n: number, vx: number, vz: number): Projectile {
  const { speed, up, forward, height } = GEAR[gear];
  const yaw = car.yaw + FAN[gear][n % FAN[gear].length]!;
  return {
    x: car.x + Math.sin(car.yaw) * forward,
    y: car.y + height,
    z: car.z + Math.cos(car.yaw) * forward,
    vx: vx + Math.sin(yaw) * speed,
    vy: up[n % up.length]! * speed,
    vz: vz + Math.cos(yaw) * speed,
    age: 0,
  };
}

/** Counts shots while the button is held, evenly at any frame rate. */
export class Trigger {
  private wait = 0;
  private count = 0;

  /** Numbers of the shots due in this frame of `dt` seconds. */
  update(gear: Gear | null, held: boolean, dt: number): number[] {
    this.wait -= Math.min(dt, 0.25);
    const due: number[] = [];
    while (gear && held && this.wait <= 0) {
      due.push(this.count++);
      this.wait += GEAR[gear].pause;
    }
    // A pause that is over does not save up shots.
    this.wait = Math.max(0, this.wait);
    return due;
  }
}

/** The water jet touches all the time but counts only now and then. */
export class JetHits {
  private readonly left = new Map<number | 'puddle', number>();

  update(dt: number): void {
    for (const [id, t] of this.left) {
      if (t <= dt) this.left.delete(id);
      else this.left.set(id, t - dt);
    }
  }

  /** Whether hitting `id`, or leaving a puddle, counts now; then not again for `pause` seconds. */
  counts(id: number | 'puddle', pause: number): boolean {
    if (this.left.has(id)) return false;
    this.left.set(id, pause);
    return true;
  }
}
/** Seconds between counted jet hits on the same gingerbread man. */
export const JET_MOB_PAUSE = 0.5;
/** Seconds between puddles the jet leaves. */
export const JET_PUDDLE_PAUSE = 0.6;
