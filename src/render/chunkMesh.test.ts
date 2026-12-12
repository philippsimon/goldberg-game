import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BLOCK_IDS } from '../map/blocks.ts';
import { createWorld, setBlock } from '../map/model.ts';
import {
  affectedChunks,
  buildChunkGeometry,
  CHUNK_SIZE,
} from './chunkMesh.ts';

const faces = (g: { indices: number[] }): number => g.indices.length / 6;

test('a lone block produces six faces', () => {
  const world = createWorld(32, 32, 8, 0);
  setBlock(world, 2, 3, 2, BLOCK_IDS.wall);
  const geo = buildChunkGeometry(world, 1, 1);
  assert.equal(faces(geo), 6);
  assert.equal(geo.positions.length, 6 * 4 * 3);
  assert.equal(geo.uvs.length, 6 * 4 * 2);
});

test('a flat slab shows only its top faces; digging reveals the hole', () => {
  const world = createWorld(16, 16, 8, 2);
  for (let x = -8; x < 8; x++) {
    for (let z = -8; z < 8; z++) {
      setBlock(world, x, 0, z, BLOCK_IDS.dirt);
      setBlock(world, x, 1, z, BLOCK_IDS.grass);
    }
  }
  assert.equal(faces(buildChunkGeometry(world, 0, 0)), CHUNK_SIZE * CHUNK_SIZE);
  setBlock(world, 0, 1, 0, BLOCK_IDS.air);
  // One top face removed; four grass sides and the dirt top revealed.
  assert.equal(
    faces(buildChunkGeometry(world, 0, 0)),
    CHUNK_SIZE * CHUNK_SIZE - 1 + 4 + 1,
  );
});

test('a change on a chunk border rebuilds both chunks', () => {
  const world = createWorld(32, 32, 8, 0);
  assert.deepEqual(affectedChunks(world, 5, 5), [{ cx: 1, cz: 1 }]);
  const border = affectedChunks(world, 0, 5)
    .map((c) => `${c.cx},${c.cz}`)
    .sort();
  assert.deepEqual(border, ['0,1', '1,1']);
  // Map edges add no out-of-range chunks.
  assert.deepEqual(affectedChunks(world, -16, -16), [{ cx: 0, cz: 0 }]);
});
