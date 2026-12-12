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
 * Watches frame times and reports when the device is too slow for high
 * quality (proposed thresholds): average below `startFps` over the start
 * window (after a warm-up for loading and stud building), or below
 * `sustainedFps` over any later `sustainedMs` window.
 */
export class FrameRateMonitor {
  private elapsed = 0;
  private startFrames = 0;
  private startTime = 0;
  private window: number[] = [];
  private windowTime = 0;
  private tripped = false;

  constructor(
    private readonly options = {
      warmupMs: 1000,
      startMs: 2000,
      startFps: 40,
      sustainedMs: 3000,
      sustainedFps: 30,
    },
  ) {}

  /**
   * Feed one frame's duration; returns true once, when it is too slow.
   * Gaps over half a second (tab hidden, debugger, window drag) are pauses,
   * not slowness, and are ignored.
   */
  frame(dtMs: number): boolean {
    if (this.tripped || dtMs <= 0 || dtMs > 500) return false;
    const o = this.options;
    this.elapsed += dtMs;
    if (this.elapsed <= o.warmupMs) return false;
    if (this.elapsed <= o.warmupMs + o.startMs) {
      this.startFrames++;
      this.startTime += dtMs;
      if (this.elapsed + dtMs > o.warmupMs + o.startMs) {
        const fps = (this.startFrames * 1000) / this.startTime;
        if (fps < o.startFps) return this.trip();
      }
      return false;
    }
    this.window.push(dtMs);
    this.windowTime += dtMs;
    while (this.windowTime - this.window[0]! >= o.sustainedMs) {
      this.windowTime -= this.window.shift()!;
    }
    if (this.windowTime >= o.sustainedMs) {
      const fps = (this.window.length * 1000) / this.windowTime;
      if (fps < o.sustainedFps) return this.trip();
    }
    return false;
  }

  private trip(): boolean {
    this.tripped = true;
    return true;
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
