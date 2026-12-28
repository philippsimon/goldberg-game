import assert from 'node:assert/strict';
import { test } from 'node:test';

import { blast, BLAST_RADIUS } from './blasting.ts';
import { AIR, BLOCK_IDS } from './blocks.ts';
import { createWorld, getBlock, type VoxelWorld } from './model.ts';
import { placePiece } from './placement.ts';
import { PLATES_PER_BRICK } from './scale.ts';

const GROUND = 13;

/** Bricks of earth on an unbreakable layer, with a plate of grass on top. */
function meadow(): VoxelWorld {
  const world = createWorld(64, 64, 60, GROUND);
  for (let x = -32; x < 32; x += 2) {
    for (let z = -32; z < 32; z += 4) {
      for (let y = 0; y < 12; y += PLATES_PER_BRICK) placePiece(world, { id: BLOCK_IDS.dirt, x, y, z, w: 2, h: PLATES_PER_BRICK, d: 4 });
      placePiece(world, { id: BLOCK_IDS.grass, x, y: 12, z, w: 2, h: 1, d: 4 });
    }
  }
  return world;
}

const topAt = (world: VoxelWorld, x: number, z: number): number => {
  let y = 59;
  while (y >= 0 && getBlock(world, x, y, z) === AIR) y--;
  return y + 1;
};

test('a shot makes a real hole in the ground, not through its bottom (REQ-101)', () => {
  const world = meadow();
  assert.ok(blast(world, 0, GROUND - 1, 0, 0).length > 0);
  assert.ok(topAt(world, 0, 0) <= GROUND - 4, `down to ${topAt(world, 0, 0)}`);
  assert.equal(topAt(world, 12, 0), GROUND);
  for (let i = 0; i < 6; i++) blast(world, 0, topAt(world, 0, 0) - 1, 0, 0);
  for (let x = -8; x < 8; x++) for (let z = -8; z < 8; z++) assert.ok(getBlock(world, x, 0, z) !== AIR);
});

test('a shot makes a hole in a wall and leaves the rest standing (REQ-101)', () => {
  const world = meadow();
  for (let x = -20; x < 20; x += 2) {
    for (let y = 15; y < 45; y += 3) placePiece(world, { id: BLOCK_IDS.wall, x, y, z: 10, w: 2, h: 3, d: 1 });
  }
  blast(world, 0, 28, 10, 0);
  assert.equal(getBlock(world, 0, 28, 10), AIR);
  assert.equal(getBlock(world, 2, 28, 10), AIR);
  const beside = Math.ceil(BLAST_RADIUS) + 2;
  assert.equal(getBlock(world, beside, 28, 10), BLOCK_IDS.wall);
  assert.equal(getBlock(world, 0, 43, 10), BLOCK_IDS.wall);
});

test('a shot fells a tree, and the same shot makes the same hole (REQ-101)', () => {
  const worlds = [meadow(), meadow()];
  for (const world of worlds) {
    for (let y = 15; y < 39; y += 3) placePiece(world, { id: BLOCK_IDS.wood, x: 0, y, z: 0, w: 1, h: 3, d: 1 });
    for (let y = 33; y < 42; y += 3) placePiece(world, { id: BLOCK_IDS.leaves, x: 1, y, z: 0, w: 2, h: 3, d: 2 });
  }
  const [a, b] = worlds.map((w) => blast(w, 1, 19, 0, 0));
  assert.deepEqual(a, b);
  for (let y = 15; y < 42; y++) {
    assert.equal(getBlock(worlds[0]!, 0, y, 0), AIR);
    assert.equal(getBlock(worlds[0]!, 1, y, 0), AIR);
  }
});
