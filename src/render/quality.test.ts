import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  FrameRateMonitor,
  QUALITY_SETTINGS,
  qualityFromQuery,
  startQuality,
  SharpnessTuner,
  sharpScaling,
  ViewDistanceTuner,
} from './quality.ts';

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

test('the view distance grows while frames are fast and shrinks when slow', () => {
  const tuner = new ViewDistanceTuner(1000, 1000, 2000);
  const run = (fps: number, ms: number) => {
    let last: number | null = null;
    for (let t = 0; t < ms; t += 1000 / fps) last = tuner.frame(1000 / fps) ?? last;
    return last;
  };
  run(60, 12000);
  assert.equal(tuner.view, 2000, 'capped at the maximum');
  run(45, 4000);
  assert.equal(tuner.view, 2000, 'between the thresholds it stays');
  run(25, 2100);
  assert.equal(tuner.view, 1600);
  run(20, 20000);
  assert.equal(tuner.view, 1000, 'never below the minimum');
});

test('sharper rendering when fast enough, back for good when too slow', () => {
  const t = new SharpnessTuner(0.5);
  const feed = (fps: number, seconds: number) => {
    let last: number | null = null;
    for (let s = 0; s < seconds * 1000; s += 1000 / fps) {
      const v = t.frame(1000 / fps);
      if (v !== null) last = v;
    }
    return last;
  };
  assert.equal(feed(60, 2), 0.5);
  assert.equal(feed(30, 2), 1);
  assert.equal(feed(60, 10), null); // does not try again
  assert.equal(new SharpnessTuner(1).frame(16), null);
  assert.equal(sharpScaling(2), 0.5);
  assert.equal(sharpScaling(3), 0.5);
  assert.equal(sharpScaling(1), 1);
});

test('phones start with low quality unless ?quality= says otherwise (REQ-054)', () => {
  assert.equal(startQuality('', true, 390), 'low');
  assert.equal(startQuality('', true, 820), 'high', 'tablet');
  assert.equal(startQuality('', false, 390), 'high', 'small desktop window');
  assert.equal(startQuality('?quality=high', true, 390), 'high');
});
