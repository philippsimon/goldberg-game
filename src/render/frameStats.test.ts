import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FrameStats, formatSlowest } from './frameStats.ts';

test('lowest frame rate of the last 60 seconds and the slowest frame (REQ-032)', () => {
  let now = 0;
  const s = new FrameStats(() => now);
  // 60 fps for 3 s, one second with 10 frames, then 60 fps again.
  const run = (fps: number, seconds: number, slowPart?: string) => {
    for (let i = 0; i < fps * seconds; i++) {
      now += 1000 / fps;
      if (slowPart && i === 3) s.add(slowPart, 80);
      s.frame(slowPart && i === 3 ? 150 : 1000 / fps);
    }
  };
  run(60, 3);
  run(10, 1, 'tiles');
  run(60, 2);
  assert.equal(s.minFps(), 10);
  const slow = s.slowest()!;
  assert.equal(slow.ms, 150);
  assert.equal(formatSlowest(slow), 'max 150 ms (tiles 80)');
  // A minute later the slow second has left the window.
  run(60, 62);
  assert.ok(s.minFps()! >= 59);
  assert.ok(s.slowest()!.ms < 20);
});
