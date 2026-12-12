import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clampToWorld, EDGE_MARGIN, HALF_SIZE } from './world.ts';

test('positions inside the map are unchanged', () => {
  assert.deepEqual(clampToWorld(0, 0), { x: 0, z: 0 });
  assert.deepEqual(clampToWorld(-3.25, 10.5), { x: -3.25, z: 10.5 });
});

test('positions beyond an edge clamp to the margin inside that edge', () => {
  const limit = HALF_SIZE - EDGE_MARGIN;
  assert.deepEqual(clampToWorld(HALF_SIZE + 5, 0), { x: limit, z: 0 });
  assert.deepEqual(clampToWorld(0, -HALF_SIZE - 0.01), { x: 0, z: -limit });
  assert.deepEqual(clampToWorld(-1000, 1000), { x: -limit, z: limit });
});

test('a corner position clamps on both axes with a custom margin', () => {
  const margin = 2;
  const limit = HALF_SIZE - margin;
  assert.deepEqual(clampToWorld(HALF_SIZE, HALF_SIZE, margin), {
    x: limit,
    z: limit,
  });
});

test('a custom map half-size changes the clamp limits', () => {
  const half = 16;
  const limit = half - EDGE_MARGIN;
  assert.deepEqual(clampToWorld(100, -100, EDGE_MARGIN, half), {
    x: limit,
    z: -limit,
  });
});
