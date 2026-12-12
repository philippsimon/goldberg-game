import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FrameRateMonitor, QUALITY_SETTINGS, qualityFromQuery } from './quality.ts';

/** Feed `seconds` of frames at a steady rate; true if it tripped. */
function run(m: FrameRateMonitor, fps: number, seconds: number): boolean {
  let tripped = false;
  for (let t = 0; t < seconds * 1000; t += 1000 / fps) {
    if (m.frame(1000 / fps)) tripped = true;
  }
  return tripped;
}

test('fast devices stay on high quality', () => {
  const m = new FrameRateMonitor();
  assert.equal(run(m, 60, 20), false);
});

test('a slow start switches to low quality once', () => {
  const m = new FrameRateMonitor();
  assert.equal(run(m, 25, 3.5), true);
  assert.equal(run(m, 10, 10), false); // reports only once
});

test('a slow loading warm-up alone does not switch', () => {
  const m = new FrameRateMonitor();
  assert.equal(run(m, 5, 0.9), false);
  assert.equal(run(m, 60, 10), false);
});

test('a later sustained slowdown switches, a short dip does not', () => {
  const dip = new FrameRateMonitor();
  run(dip, 60, 5);
  assert.equal(run(dip, 20, 1), false);
  assert.equal(run(dip, 60, 5), false);
  const slow = new FrameRateMonitor();
  run(slow, 60, 5);
  assert.equal(run(slow, 20, 4), true);
});

test('quality can be forced from the address; low drops studs', () => {
  assert.equal(qualityFromQuery('?quality=low'), 'low');
  assert.equal(qualityFromQuery('?quality=high&x=1'), 'high');
  assert.equal(qualityFromQuery('?quality=ultra'), null);
  assert.equal(qualityFromQuery(''), null);
  assert.equal(QUALITY_SETTINGS.low.studs, false);
  assert.ok(QUALITY_SETTINGS.low.hardwareScaling > 1);
});

test('pauses such as a hidden tab are not counted as slowness', () => {
  const m = new FrameRateMonitor();
  run(m, 60, 5);
  for (let i = 0; i < 20; i++) assert.equal(m.frame(1000), false);
  assert.equal(run(m, 60, 5), false);
});
