import assert from 'node:assert/strict';
import { test } from 'node:test';

import { blocksPlayer } from '../player.ts';
import { BLOCK_IDS } from './blocks.ts';
import { columnBlock, duploChunk } from './duploChunks.ts';
import { type Chunk, createWorld, getBlock, hasColumn, type VoxelWorld } from './model.ts';
import { pieceAt, removePiece } from './pieces.ts';

const P = 3;

/** Flat Duplo ground at plate 60 with one 2-brick building cell. */
function columns() {
  const cols = [];
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 4; i++) {
      const building = i === 3 && j === 3;
      cols.push({
        ground: 60,
        top: building ? 72 : 60,
        topId: building ? BLOCK_IDS.roof : BLOCK_IDS.grass,
        solid: 0,
        solidId: 0,
        crown: [] as Array<[number, number]>,
      });
    }
  }
  return cols;
}

/** A 16 x 16 grid with one Duplo chunk east of it (chunk index 1, 0). */
function worldWithDuplo(): { world: VoxelWorld; chunk: Chunk } {
  const world = createWorld(16, 16, 120, 60);
  const chunk = duploChunk(columns(), 8, -8, 100, 200);
  world.outer = {
    half: 64,
    chunk: (cx, cz) => (cx === 1 && cz === 0 ? chunk : undefined),
  };
  return { world, chunk };
}

test('Duplo cell columns: earth, surface, walls and roofs (REQ-040)', () => {
  const [grass, , , , , , , , , , , , , , , building] = columns();
  assert.equal(columnBlock(grass!, 8), BLOCK_IDS.earth);
  assert.equal(columnBlock(grass!, 9), BLOCK_IDS.grass);
  assert.equal(columnBlock(grass!, 10), BLOCK_IDS.air);
  assert.equal(columnBlock(building!, 9), BLOCK_IDS.paved);
  assert.equal(columnBlock(building!, 10), BLOCK_IDS.wall);
  assert.equal(columnBlock(building!, 11), BLOCK_IDS.roof);
});

test('Duplo chunks are made of 2 x 2 and 2 x 4 Duplo bricks (REQ-040)', () => {
  const { world } = worldWithDuplo();
  assert.ok(hasColumn(world, 9, -8));
  assert.equal(getBlock(world, 9, 59, -8), BLOCK_IDS.grass);
  assert.equal(getBlock(world, 9, 60, -8), BLOCK_IDS.air);
  // Map cell (100, 200) at Duplo layer 9 (odd) joins along z with 201.
  const top = pieceAt(world, 9, 59, -8, P)!;
  assert.deepEqual(
    { x: top.x, y: top.y, z: top.z, w: top.w, h: top.h, d: top.d, duplo: top.duplo },
    { x: 8, y: 54, z: -8, w: 4, h: 6, d: 8, duplo: true },
  );
  // One layer down (even) the earth joins along x.
  const below = pieceAt(world, 9, 50, -8, P)!;
  assert.deepEqual([below.x, below.y, below.w, below.d], [8, 48, 8, 4]);
  // Below the stored window the fill is 2 x 2 Duplo bricks of earth.
  const deep = pieceAt(world, 13, 10, -3, P)!;
  assert.deepEqual([deep.id, deep.x, deep.y, deep.z, deep.w, deep.h, deep.d], [BLOCK_IDS.earth, 12, 6, -4, 4, 6, 4]);
});

test('removing a Duplo brick takes the whole brick; the player stands on Duplo chunks', () => {
  const { world } = worldWithDuplo();
  assert.ok(blocksPlayer(world, 10, 59, -6));
  assert.ok(!blocksPlayer(world, 10, 60, -6));
  const removed = removePiece(world, 10, 57, -6, P)!;
  assert.deepEqual([removed.w, removed.h, removed.d], [4, 6, 8]);
  for (let z = -8; z < 0; z++) {
    for (let x = 8; x < 12; x++) assert.equal(getBlock(world, x, 56, z), BLOCK_IDS.air);
  }
  assert.equal(getBlock(world, 12, 59, -8), BLOCK_IDS.grass);
  assert.ok(!blocksPlayer(world, 10, 55, -6));
  assert.ok(blocksPlayer(world, 10, 53, -6));
});
