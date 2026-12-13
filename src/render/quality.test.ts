import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  AutoQuality,
  type Quality,
  QUALITY_SETTINGS,
  qualityFromQuery,
  startQuality,
  SharpnessTuner,
  sharpScaling,
  ViewDistanceTuner,
} from './quality.ts';

/** Feed `seconds` of frames at a steady rate; the last change, if any. */
function run(a: AutoQuality, fps: number, seconds: number): Quality | null {
  let changed: Quality | null = null;
  for (let t = 0; t < seconds * 1000; t += 1000 / fps) changed = a.frame(1000 / fps) ?? changed;
  return changed;
}

test('a tablet at 40-50 fps stays on high despite a slow loading start (REQ-070)', () => {
  const a = new AutoQuality('high');
  assert.equal(run(a, 8, 5), null); // loading
  assert.equal(run(a, 25, 8), null); // first meshes
  assert.equal(run(a, 45, 120), null);
  assert.equal(a.quality, 'high');
});

test('a device slow for a whole minute goes low; a very slow one at once', () => {
  const slow = new AutoQuality('high');
  run(slow, 60, 6);
  assert.equal(run(slow, 26, 30), null);
  assert.equal(run(slow, 26, 31), 'low');
  const verySlow = new AutoQuality('high');
  run(verySlow, 60, 6);
  assert.equal(run(verySlow, 12, 11), 'low');
});

test('low goes back to high when there is room, and waits after a failed try', () => {
  const a = new AutoQuality('low');
  run(a, 60, 6);
  assert.equal(run(a, 60, 61), 'high');
  // High is too slow: back to low, then no new try for a while.
  assert.equal(run(a, 25, 61), 'low');
  assert.equal(run(a, 60, 120), null);
  assert.equal(a.quality, 'low');
  assert.equal(run(a, 60, 240), 'high');
});

test('pauses such as a hidden tab are not counted as slowness', () => {
  const a = new AutoQuality('high');
  run(a, 60, 6);
  for (let i = 0; i < 200; i++) assert.equal(a.frame(2000), null);
  assert.equal(run(a, 60, 70), null);
});

test('quality can be forced from the address; low drops studs', () => {
  assert.equal(qualityFromQuery('?quality=low'), 'low');
  assert.equal(qualityFromQuery('?quality=high&x=1'), 'high');
  assert.equal(qualityFromQuery('?quality=ultra'), null);
  assert.equal(qualityFromQuery(''), null);
  assert.equal(QUALITY_SETTINGS.low.studs, false);
  assert.ok(QUALITY_SETTINGS.low.hardwareScaling > 1);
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
