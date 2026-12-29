import assert from 'node:assert/strict';
import { test } from 'node:test';

import { padInput, padStick } from './gamepad.ts';
import { RUN_SPEED, topSpeed, walkVelocity, WALK_SPEED } from './player.ts';

test('gamepad sticks: dead zone, forward is up, button A jumps (REQ-046)', () => {
  assert.deepEqual(padStick(0.1, 0.05), [0, 0]);
  const [x, y] = padStick(0, -1);
  assert.ok(Math.abs(x) < 1e-9 && Math.abs(y + 1) < 1e-9);
  const p = padInput([0, -1, 0.5, 0], [true]);
  assert.ok(Math.abs(p.mz - 1) < 1e-9);
  assert.ok(p.lookX > 0 && p.lookX < 1);
  assert.equal(p.jump, true);
  assert.equal(padInput([], []).jump, false);
  // From a car, X or the right trigger shoots (REQ-101).
  assert.equal(padInput([], [false, false, true]).fire, true);
  assert.equal(padInput([], []).fire, false);
  // B is the horn (REQ-106).
  assert.equal(padInput([], [false, true]).horn, true);
  assert.equal(padInput([], []).horn, false);
});

test('running: Shift on keys, full stick push on analog input (REQ-046)', () => {
  assert.equal(topSpeed(false, false), WALK_SPEED);
  assert.equal(topSpeed(false, true), RUN_SPEED);
  assert.equal(topSpeed(true, false), RUN_SPEED);
  assert.ok(RUN_SPEED > WALK_SPEED * 1.5);
  // A stick pushed half way runs at half the running speed.
  const half = walkVelocity(0, 0.5, 0, topSpeed(true, false));
  assert.ok(Math.abs(half.vz - RUN_SPEED / 2) < 1e-9);
});
