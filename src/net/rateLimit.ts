/** Limits how many messages one connection may send (REQ-103). */
export class RateLimit {
  private left: number;
  private last: number;

  constructor(
    /** Messages per second in the long run. */
    private readonly perSecond: number,
    /** Messages at once, e.g. the bricks of a car crash. */
    private readonly burst: number,
    private readonly now: () => number = Date.now,
  ) {
    this.left = burst;
    this.last = now();
  }

  /** Count one message; false when it is one too many. */
  allow(): boolean {
    const now = this.now();
    this.left = Math.min(this.burst, this.left + ((now - this.last) / 1000) * this.perSecond);
    this.last = now;
    if (this.left < 1) return false;
    this.left--;
    return true;
  }
}
