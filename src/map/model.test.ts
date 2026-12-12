import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AIR, BLOCK_IDS } from './blocks.ts';
import {
  chunkAt,
  chunkLayerRange,
  createWorld,
  getBlock,
  getShape,
  reserveLayers,
  setBlock,
  setShape,
  storedBytes,
  tileAll,
} from './model.ts';

const DIRT = BLOCK_IDS.dirt;
const GRASS = BLOCK_IDS.grass;

/** A 32x32 world whose chunks store layers 20..23 above dirt fill. */
function windowed() {
  const world = createWorld(32, 32, 64, 24);
  for (const chunk of world.chunks) {
    chunk.fill = DIRT;
    chunk.base = 24;
    reserveLayers(chunk, 20, 24);
  }
  return world;
}

test('cells below a window read as fill, above as air', () => {
  const world = windowed();
  assert.equal(getBlock(world, 0, 0, 0), DIRT);
  assert.equal(getBlock(world, 0, 19, 0), DIRT);
  assert.equal(getBlock(world, 0, 23, 0), DIRT, 'reserved layers took the fill');
  assert.equal(getBlock(world, 0, 24, 0), AIR);
  assert.equal(getBlock(world, 0, 63, 0), AIR);
  assert.equal(storedBytes(world), 4 * 2 * 4 * 256);
});

test('writing outside a window grows it and keeps old cells', () => {
  const world = windowed();
  setBlock(world, 3, 23, -5, GRASS);
  setBlock(world, 3, 40, -5, GRASS);
  setBlock(world, 3, 2, -5, AIR);
  const chunk = chunkAt(world, 1, 0)!;
  assert.ok(chunk.base <= 2 && chunk.base + chunk.layers > 40);
  assert.equal(getBlock(world, 3, 23, -5), GRASS);
  assert.equal(getBlock(world, 3, 40, -5), GRASS);
  assert.equal(getBlock(world, 3, 2, -5), AIR);
  assert.equal(getBlock(world, 3, 1, -5), DIRT);
  assert.equal(getBlock(world, 4, 2, -5), DIRT, 'grown layers below are fill');
  assert.equal(getBlock(world, 4, 39, -5), AIR, 'grown layers above are air');
  // Other chunks keep their windows.
  assert.equal(chunkAt(world, 0, 0)!.base, 20);
});

test('writing the implicit value stores nothing', () => {
  const world = windowed();
  const before = storedBytes(world);
  setBlock(world, 0, 5, 0, DIRT);
  setBlock(world, 0, 50, 0, AIR);
  setShape(world, 0, 50, 0, 0);
  assert.equal(storedBytes(world), before);
  assert.equal(getShape(world, 0, 5, 0), 0);
});

test('layer range covers neighbours that expose the fill', () => {
  const world = windowed();
  assert.deepEqual(chunkLayerRange(world, 0, 0), [19, 24]);
  setBlock(world, 3, 2, -5, AIR); // digs chunk (1, 0) down to layer 2
  const [lo] = chunkLayerRange(world, 0, 0);
  assert.ok(lo <= 2, 'neighbour pit exposes this chunk down to it');
});

test('the lazy tiler runs once per chunk on first piece access', () => {
  const world = windowed();
  const calls: string[] = [];
  world.tiler = (_w, cx, cz) => calls.push(`${cx},${cz}`);
  getBlock(world, 0, 21, 0);
  assert.deepEqual(calls, [], 'reading blocks does not tile');
  getShape(world, 0, 21, 0);
  getShape(world, 1, 21, 0);
  setBlock(world, -16, 21, -16, AIR);
  assert.deepEqual(calls, ['1,1', '0,0']);
  tileAll(world);
  assert.equal(calls.length, 4);
});
