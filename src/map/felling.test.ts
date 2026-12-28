import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BLOCK_IDS } from './blocks.ts';
import { fellTree, smashable } from './felling.ts';
import { createWorld, getBlock, setBlock, type VoxelWorld } from './model.ts';

const GROUND = 6;

function meadow(): VoxelWorld {
  const world = createWorld(64, 64, 120, GROUND);
  for (let x = -32; x < 32; x++) for (let z = -32; z < 32; z++) for (let y = 0; y < GROUND; y++) setBlock(world, x, y, z, BLOCK_IDS.grass);
  return world;
}

/** Trunk of six bricks with a crown of the given radius. */
function tree(world: VoxelWorld, x: number, z: number, radius = 4): void {
  for (let y = 0; y < 18; y++) setBlock(world, x, GROUND + y, z, BLOCK_IDS.wood);
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dz = -radius; dz <= radius; dz++) {
      if (Math.hypot(dx, dz) > radius) continue;
      for (let y = 15; y < 33; y++) if (getBlock(world, x + dx, GROUND + y, z + dz) === BLOCK_IDS.air) setBlock(world, x + dx, GROUND + y, z + dz, BLOCK_IDS.leaves);
    }
  }
}

function count(world: VoxelWorld, id: number): number {
  let n = 0;
  for (let x = -32; x < 32; x++) for (let z = -32; z < 32; z++) for (let y = 0; y < 60; y++) if (getBlock(world, x, y, z) === id) n++;
  return n;
}

test('a felled tree goes with its whole crown (REQ-097)', () => {
  const world = meadow();
  tree(world, 0, 0);
  const ground = count(world, BLOCK_IDS.grass);
  assert.ok(fellTree(world, 0, GROUND + 4, 0).length > 10);
  assert.equal(count(world, BLOCK_IDS.wood) + count(world, BLOCK_IDS.leaves), 0);
  assert.equal(count(world, BLOCK_IDS.grass), ground);
  assert.deepEqual(fellTree(world, 0, GROUND + 4, 0), [], 'a second time does nothing');
});

test('the tree next to it keeps its trunk and most of its crown', () => {
  const world = meadow();
  tree(world, 0, 0);
  tree(world, 7, 0);
  const alone = meadow();
  tree(alone, 7, 0);
  const wood = count(alone, BLOCK_IDS.wood);
  const crown = count(alone, BLOCK_IDS.leaves);
  fellTree(world, 0, GROUND + 4, 0);
  assert.equal(count(world, BLOCK_IDS.wood), wood);
  assert.ok(count(world, BLOCK_IDS.leaves) > 0.8 * crown);
});

test('walls and trunks break, the ground does not (REQ-097)', () => {
  for (const name of ['wall', 'window', 'wood', 'fence', 'plaster', 'glass', 'tile'] as const) assert.ok(smashable(BLOCK_IDS[name]), name);
  for (const name of ['air', 'grass', 'street', 'earth', 'dirt', 'gravel', 'water'] as const) assert.ok(!smashable(BLOCK_IDS[name]), name);
});
