/**
 * Frame statistics for the debug display (REQ-032): the lowest frame rate
 * of the last 60 seconds, the slowest frame and what took the time in it
 * (named parts such as loading tiles or building meshes), to find
 * stutters while walking.
 */

/** Seconds the lowest frame rate looks back. */
export const WINDOW_SECONDS = 60;

export interface SlowFrame {
  ms: number;
  /** Milliseconds per named part during that frame. */
  parts: Record<string, number>;
  /** Seconds ago. */
  age: number;
}

export class FrameStats {
  /** Frames counted per whole second, newest last. */
  private seconds: Array<{ at: number; frames: number }> = [];
  private parts: Record<string, number> = {};
  private slow: Array<{ at: number; ms: number; parts: Record<string, number> }> = [];

  /** Slow frames recorded for a measurement (debug hook), if asked. */
  log: { over: number; frames: Array<{ ms: number; parts: Record<string, number> }> } | null = null;

  constructor(private readonly now: () => number = () => performance.now()) {}

  /** Add time spent in a named part of the current frame. */
  add(part: string, ms: number): void {
    this.parts[part] = (this.parts[part] ?? 0) + ms;
  }

  /** Time a named part of the current frame. */
  time<T>(part: string, fn: () => T): T {
    const t0 = this.now();
    try {
      return fn();
    } finally {
      this.add(part, this.now() - t0);
    }
  }

  /** A frame ended after `ms` milliseconds. */
  frame(ms: number): void {
    const t = this.now();
    const second = Math.floor(t / 1000);
    const last = this.seconds[this.seconds.length - 1];
    if (last && last.at === second) last.frames++;
    else this.seconds.push({ at: second, frames: 1 });
    while (this.seconds.length > 0 && this.seconds[0]!.at <= second - WINDOW_SECONDS - 1) this.seconds.shift();
    this.slow.push({ at: t, ms, parts: this.parts });
    if (this.log && ms >= this.log.over) this.log.frames.push({ ms, parts: this.parts });
    this.parts = {};
    // Keep only frames that can still be the slowest of the window.
    this.slow = this.slow.filter((f) => f.at > t - WINDOW_SECONDS * 1000);
    if (this.slow.length > 1) {
      const worst = this.slow.reduce((a, b) => (b.ms >= a.ms ? b : a));
      this.slow = [worst, this.slow[this.slow.length - 1]!].filter((f, i, a) => a.indexOf(f) === i);
    }
  }

  /** Lowest frames per second over the whole seconds of the window. */
  minFps(): number | null {
    const now = Math.floor(this.now() / 1000);
    // The running second is not complete yet.
    const full = this.seconds.filter((s) => s.at < now);
    if (full.length === 0) return null;
    let min = Infinity;
    for (let i = 0; i < full.length; i++) {
      // A second without any frame counts as 0.
      if (i > 0 && full[i]!.at - full[i - 1]!.at > 1) min = 0;
      min = Math.min(min, full[i]!.frames);
    }
    return min;
  }

  /** The slowest frame of the window, with its parts. */
  slowest(): SlowFrame | null {
    if (this.slow.length === 0) return null;
    const worst = this.slow.reduce((a, b) => (b.ms >= a.ms ? b : a));
    return { ms: worst.ms, parts: worst.parts, age: (this.now() - worst.at) / 1000 };
  }
}

/** One short line: the slowest frame and its biggest parts. */
export function formatSlowest(s: SlowFrame | null): string {
  if (!s) return 'max –';
  const parts = Object.entries(s.parts)
    .filter(([, ms]) => ms >= 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, ms]) => `${name} ${Math.round(ms)}`)
    .join(', ');
  return `max ${Math.round(s.ms)} ms${parts ? ` (${parts})` : ''}`;
}

/** Shared by the game loop and the tile loader. */
export const frameStats = new FrameStats();
