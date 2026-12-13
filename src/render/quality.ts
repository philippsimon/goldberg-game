/**
 * Graphics quality levels and automatic low-performance detection
 * (REQ-031). Pure so the switching rules can be unit-tested.
 */

export type Quality = 'high' | 'low';

export interface QualitySettings {
  /** Draw studs (within the stud distance). */
  studs: boolean;
  /** Studs within this distance, studs (their own level against aliasing). */
  studDistance: number;
  /** Babylon hardware scaling level: 1 = full resolution, higher = fewer pixels. */
  hardwareScaling: number;
  /** Distance levels (REQ-037): full pieces, then Duplo-size boxes. */
  nearDistance: number;
  midDistance: number;
  /** Surroundings (REQ-038): big boxes within, horizon boxes up to view. */
  farDistance: number;
  viewDistance: number;
  /** Furthest the view may grow to when the frame rate allows it. */
  maxViewDistance: number;
}

export const QUALITY_SETTINGS: Record<Quality, QualitySettings> = {
  high: {
    studs: true,
    // Proposed (owner request 2026-12-12, against aliasing): studs up to
    // about 17 m, sinking smoothly over the outer half.
    studDistance: 48,
    hardwareScaling: 1,
    // Full detail up to about 70 m so buildings do not change style just
    // before the player (owner request 2026-12-12).
    nearDistance: 192,
    midDistance: 512,
    farDistance: 900,
    viewDistance: 2600,
    // About 3.3 km; the surroundings reach about 3.9 km.
    maxViewDistance: 9000,
  },
  // Proposed: no studs, about 64 % of the pixels (1 / 1.25²), and shorter
  // distance levels.
  low: {
    studs: false,
    studDistance: 0,
    hardwareScaling: 1.25,
    nearDistance: 112,
    midDistance: 320,
    farDistance: 512,
    viewDistance: 1500,
    maxViewDistance: 4000,
  },
};

export const QUALITY_LABELS: Record<Quality, string> = {
  high: 'Grafik: hoch / graphics: high',
  low: 'Grafik: niedrig / graphics: low',
};

/** Quality forced by `?quality=low|high` in the address, if any. */
/**
 * Quality to start with (REQ-054): ?quality= if given, else low on phones
 * (a coarse pointer and a short screen side under 600 CSS pixels,
 * proposed), so they load fewer bricks before the first picture.
 */
export function startQuality(search: string, coarsePointer: boolean, shortSide: number): Quality {
  return qualityFromQuery(search) ?? (coarsePointer && shortSide < 600 ? 'low' : 'high');
}

export function qualityFromQuery(search: string): Quality | null {
  const value = new URLSearchParams(search).get('quality');
  return value === 'low' || value === 'high' ? value : null;
}

/**
 * Automatic quality during the whole game (REQ-031, REQ-070), from the
 * average frame rate of the last 60 seconds instead of the first seconds,
 * when loading still lowers the frame rate (owner report 2026-12-13: a
 * tablet at 40-50 fps on high was switched to low). Proposed rules:
 * - the first `warmupMs` (loading, first meshes) are not counted, nor are
 *   pauses over half a second (hidden tab, window drag);
 * - on high, below `lowFps` averaged over a full window: low;
 *   much slower (`veryLowFps` over `quickMs`): low at once;
 * - on low, at least `highFps` averaged over a full window: try high
 *   again; if that goes back to low, wait `retryMs` (doubled each time)
 *   before the next try.
 * The window starts again after every change.
 */
export class AutoQuality {
  private elapsed = 0;
  /** Frame times of the window, oldest first. */
  private frames: number[] = [];
  private head = 0;
  private time = 0;
  private retryWait = 0;
  private lastUp = -Infinity;
  private retries = 0;

  constructor(
    public quality: Quality,
    private readonly options = {
      warmupMs: 5000,
      windowMs: 60_000,
      lowFps: 30,
      quickMs: 10_000,
      veryLowFps: 20,
      highFps: 55,
      retryMs: 5 * 60_000,
    },
  ) {}

  /** Average frames per second of the window so far (0 when empty). */
  averageFps(): number {
    const n = this.frames.length - this.head;
    return this.time > 0 ? (n * 1000) / this.time : 0;
  }

  /** The quality was changed by hand or by a setting: start again. */
  set(quality: Quality): void {
    this.quality = quality;
    this.restart();
  }

  /** Feed one frame's duration; returns the new quality when it changes. */
  frame(dtMs: number): Quality | null {
    if (dtMs <= 0 || dtMs > 500) return null;
    const o = this.options;
    this.elapsed += dtMs;
    if (this.elapsed <= o.warmupMs) return null;
    this.retryWait = Math.max(0, this.retryWait - dtMs);
    this.frames.push(dtMs);
    this.time += dtMs;
    while (this.time - this.frames[this.head]! >= o.windowMs) this.time -= this.frames[this.head++]!;
    if (this.head > 4096) {
      this.frames = this.frames.slice(this.head);
      this.head = 0;
    }
    const fps = this.averageFps();
    const full = this.time >= o.windowMs - 1000;
    if (this.quality === 'high') {
      if ((full && fps < o.lowFps) || (this.time >= o.quickMs && fps < o.veryLowFps)) {
        // Going back down soon after trying high: wait longer next time.
        if (this.elapsed - this.lastUp < o.windowMs * 2) {
          this.retryWait = o.retryMs * 2 ** this.retries++;
        }
        return this.change('low');
      }
    } else if (full && fps >= o.highFps && this.retryWait === 0) {
      this.lastUp = this.elapsed;
      return this.change('high');
    }
    return null;
  }

  private change(q: Quality): Quality {
    this.quality = q;
    this.restart();
    return q;
  }

  private restart(): void {
    this.frames = [];
    this.head = 0;
    this.time = 0;
  }
}

/**
 * Widens or narrows the view (fog) distance to the device's frame rate
 * (owner request 2026-12-12: further fog where the computer allows it,
 * staying above 30-40 frames per second). Proposed thresholds: every
 * `windowMs` the average decides: at or above `raiseFps` the view grows
 * by `step`, below `lowerFps` it shrinks, between them it stays.
 */
export class ViewDistanceTuner {
  private time = 0;
  private frames = 0;

  constructor(
    public view: number,
    private min: number,
    private max: number,
    private readonly options = { windowMs: 2000, raiseFps: 50, lowerFps: 38, step: 1.25 },
  ) {}

  /** Feed one frame's duration; returns the new view when it changes. */
  frame(dtMs: number): number | null {
    if (dtMs <= 0 || dtMs > 500) return null;
    this.time += dtMs;
    this.frames++;
    if (this.time < this.options.windowMs) return null;
    const fps = (this.frames * 1000) / this.time;
    this.time = 0;
    this.frames = 0;
    const o = this.options;
    let next = this.view;
    if (fps >= o.raiseFps) next = Math.min(this.max, this.view * o.step);
    else if (fps < o.lowerFps) next = Math.max(this.min, this.view / o.step);
    if (next === this.view) return null;
    this.view = next;
    return next;
  }

  /** Start again from `view` within new bounds (quality change). */
  reset(view: number, min: number, max: number): void {
    this.view = view;
    this.min = min;
    this.max = max;
    this.time = 0;
    this.frames = 0;
  }
}

/**
 * Anti-aliasing by sharper rendering where the device allows it (owner
 * request 2026-12-12): on high-density screens the game first renders at
 * CSS pixels (scaling 1); when the average frame rate over `windowMs` is
 * at or above `raiseFps`, it switches to the full device resolution
 * (`sharp`, such as 0.5 for twice the pixels per side), which smooths edges
 * and texture detail. Below `lowerFps` it goes back for the rest of the
 * session, so it never swings back and forth. Thresholds proposed.
 */
export class SharpnessTuner {
  scaling = 1;
  private time = 0;
  private frames = 0;
  private gaveUp = false;

  constructor(
    private readonly sharp: number,
    private readonly options = { windowMs: 1500, raiseFps: 55, lowerFps: 45 },
  ) {}

  /** Feed one frame's duration; returns the new scaling when it changes. */
  frame(dtMs: number): number | null {
    if (dtMs <= 0 || dtMs > 500 || this.sharp >= 1) return null;
    this.time += dtMs;
    this.frames++;
    if (this.time < this.options.windowMs) return null;
    const fps = (this.frames * 1000) / this.time;
    this.time = 0;
    this.frames = 0;
    if (this.scaling === 1 && !this.gaveUp && fps >= this.options.raiseFps) {
      this.scaling = this.sharp;
      return this.scaling;
    }
    if (this.scaling < 1 && fps < this.options.lowerFps) {
      this.scaling = 1;
      this.gaveUp = true;
      return 1;
    }
    return null;
  }

  /** Back to CSS pixels, with a new chance (quality change). */
  reset(): void {
    this.scaling = 1;
    this.time = 0;
    this.frames = 0;
  }
}

/** Sharpest scaling worth trying for a device pixel ratio (at most 2x). */
export function sharpScaling(devicePixelRatio: number): number {
  return 1 / Math.min(2, Math.max(1, devicePixelRatio || 1));
}
