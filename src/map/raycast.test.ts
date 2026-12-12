import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BLOCK_IDS } from './blocks.ts';
import { createWorld, setBlock } from './model.ts';
import { raycastBlock } from './raycast.ts';

test('a ray looking down hits the ground block below with an up normal', () => {
  const world = createWorld(16, 16, 12, 4);
  setBlock(world, 0, 3, 0, BLOCK_IDS.grass);
  const hit = raycastBlock(world, [0.5, 5.7, 0.5], [0, -1, 0], 5, 1);
  assert.ok(hit);
  assert.deepEqual([hit.x, hit.y, hit.z], [0, 3, 0]);
  assert.deepEqual(hit.normal, [0, 1, 0]);
  assert.ok(Math.abs(hit.distance - 1.7) < 1e-9);
});

test('a diagonal ray finds the first block in its path', () => {
  const world = createWorld(16, 16, 12, 4);
  setBlock(world, 3, 5, 0, BLOCK_IDS.wall);
  setBlock(world, 5, 5, 0, BLOCK_IDS.wall);
  const hit = raycastBlock(world, [0.5, 5.5, 0.5], [1, 0, 0.05], 5, 1);
  assert.ok(hit);
  assert.deepEqual([hit.x, hit.y, hit.z], [3, 5, 0]);
  assert.deepEqual(hit.normal, [-1, 0, 0]);
});

test('blocks beyond reach and empty sky are not hit', () => {
  const world = createWorld(16, 16, 12, 4);
  setBlock(world, 7, 5, 0, BLOCK_IDS.wall);
  assert.equal(raycastBlock(world, [0.5, 5.5, 0.5], [1, 0, 0], 5, 1), null);
  assert.equal(raycastBlock(world, [0.5, 5.5, 0.5], [0, 1, 0], 5, 1), null);
  assert.equal(raycastBlock(world, [0.5, 5.5, 0.5], [0, 0, 0]), null);
});

test('brick-height voxels: distances stay in world units', () => {
  const world = createWorld(16, 16, 12, 4);
  setBlock(world, 0, 3, 0, BLOCK_IDS.grass);
  // Top of layer 3 is at 4 * 1.2 = 4.8; looking down from 6.8 hits at 2.0.
  const hit = raycastBlock(world, [0.5, 6.8, 0.5], [0, -1, 0], 5, 1.2);
  assert.ok(hit);
  assert.deepEqual([hit.x, hit.y, hit.z], [0, 3, 0]);
  assert.ok(Math.abs(hit.distance - 2) < 1e-9);
});
