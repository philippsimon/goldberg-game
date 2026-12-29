/**
 * Game controller input (REQ-046) through the browser Gamepad API with the
 * standard mapping: left stick walks (full push runs), right stick looks,
 * button A (0) jumps (handbrake in a car), button Y (3) gets in and out,
 * button X (2) or the right trigger (7) shoots from a car, button B (1)
 * sounds its horn. Pure so it can be unit-tested.
 */

/** Stick values below this are ignored (worn sticks rest off centre). */
export const PAD_DEAD_ZONE = 0.15;

/** Look speed at full right-stick push, radians per second (proposed). */
export const PAD_LOOK_SPEED = 2.5;

export interface PadInput {
  mx: number;
  mz: number;
  /** Right stick, -1..1: yaw (right positive) and pitch (down positive). */
  lookX: number;
  lookY: number;
  jump: boolean;
  /** Get into or out of a car (REQ-094). */
  car: boolean;
  /** Shoot, spray or throw from a car (REQ-101). */
  fire: boolean;
  /** Sound the horn (REQ-106). */
  horn: boolean;
}

/** One stick with a radial dead zone, rescaled so it starts at zero. */
export function padStick(x: number, y: number, deadZone = PAD_DEAD_ZONE): [number, number] {
  const len = Math.hypot(x, y);
  if (len <= deadZone) return [0, 0];
  const strength = Math.min(1, (len - deadZone) / (1 - deadZone));
  return [(x / len) * strength, (y / len) * strength];
}

/** Input from a gamepad's axes and pressed buttons (standard mapping). */
export function padInput(axes: readonly number[], pressed: readonly boolean[]): PadInput {
  const [mx, my] = padStick(axes[0] ?? 0, axes[1] ?? 0);
  const [lookX, lookY] = padStick(axes[2] ?? 0, axes[3] ?? 0);
  // Screen y is down on the stick: pushing up walks forward.
  return { mx, mz: -my, lookX, lookY, jump: pressed[0] ?? false, car: pressed[3] ?? false, fire: (pressed[2] ?? false) || (pressed[7] ?? false), horn: pressed[1] ?? false };
}

/** The first connected gamepad's input, or null without one. */
export function readGamepad(): PadInput | null {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
  for (const pad of navigator.getGamepads()) {
    if (!pad?.connected) continue;
    return padInput(
      pad.axes,
      pad.buttons.map((b) => b.pressed),
    );
  }
  return null;
}
