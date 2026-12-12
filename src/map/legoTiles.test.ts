import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BLOCK_IDS } from './blocks.ts';
import {
  decodeTile,
  encodeTile,
  LegoTiles,
  legoMetaOf,
  maskFromRuns,
  maskRuns,
  TILE_CHUNKS,
  worldFromMeta,
} from './legoTiles.ts';
import { createWorld, getBlock, reserveLayers, setBlock } from './model.ts';

test('lego mask runs round-trip', () => {
  const mask = Uint8Array.from([1, 1, 0, 0, 0, 1, 0]);
  const runs = maskRuns(mask);
  assert.deepEqual(runs, [0, 2, 3, 1, 1]);
  assert.deepEqual(maskFromRuns(runs, mask.length), mask);
});

/** Two tiles wide; the toy-brick region leaves out one chunk. */
function sample() {
  const chunks = TILE_CHUNKS * 2;
  const lego = new Uint8Array(chunks * TILE_CHUNKS).fill(1);
  lego[3] = 0;
  const size = chunks * 16;
  const world = createWorld(size, TILE_CHUNKS * 16, 32, 4, lego);
  for (const chunk of world.chunks) if (chunk) reserveLayers(chunk, 2, 6);
  setBlock(world, -size / 2 + 5, 4, -TILE_CHUNKS * 8 + 7, BLOCK_IDS.wall);
  setBlock(world, size / 2 - 3, 5, TILE_CHUNKS * 8 - 2, BLOCK_IDS.roof);
  return world;
}

test('toy-brick tiles round-trip through meta and tiles (REQ-047)', () => {
  const world = sample();
  const meta = legoMetaOf(world);
  assert.deepEqual(meta.tiles, ['0_0', '1_0']);
  const back = worldFromMeta(meta);
  assert.equal(back.chunks.filter(Boolean).length, 0);
  decodeTile(back, 0, 0, encodeTile(world, 0, 0));
  decodeTile(back, 1, 0, encodeTile(world, 1, 0));
  assert.equal(back.chunks[3], undefined);
  world.chunks.forEach((c, i) => {
    if (!c) return;
    const b = back.chunks[i]!;
    assert.deepEqual([b.base, b.layers, b.fill], [c.base, c.layers, c.fill]);
    assert.deepEqual(b.data, c.data);
  });
  assert.equal(getBlock(back, -world.sizeX / 2 + 5, 4, -TILE_CHUNKS * 8 + 7), BLOCK_IDS.wall);
  assert.equal(getBlock(back, world.sizeX / 2 - 3, 5, TILE_CHUNKS * 8 - 2), BLOCK_IDS.roof);
});

test('tiles load near the player and untouched ones are dropped far away (REQ-047)', async () => {
  const world = sample();
  const meta = legoMetaOf(world);
  const back = worldFromMeta(meta);
  const fetched: string[] = [];
  const tiles = new LegoTiles(
    back,
    meta,
    async (i, j) => {
      fetched.push(`${i}_${j}`);
      return encodeTile(world, i, j);
    },
    false,
  );
  const left = -world.sizeX / 4;
  await tiles.loadAround(left, 0, 10);
  assert.deepEqual(fetched, ['0_0']);
  assert.equal(tiles.takeChanges().arrived.length, TILE_CHUNKS * TILE_CHUNKS - 1);
  await tiles.loadAround(left, 0, 1000);
  assert.equal(tiles.loadedTiles, 2);
  tiles.takeChanges();
  // Far from the right tile: it goes, unless it was changed.
  tiles.markEdited(left, 0);
  tiles.evict(left, 0, 10);
  assert.equal(tiles.loadedTiles, 1);
  assert.equal(tiles.takeChanges().left.length, TILE_CHUNKS * TILE_CHUNKS);
  tiles.evict(world.sizeX, 0, 10);
  assert.equal(tiles.loadedTiles, 1);
});

test('a wider ring keeps only the column tops of tiles (REQ-047)', async () => {
  const world = sample();
  const meta = legoMetaOf(world);
  const back = worldFromMeta(meta);
  const tiles = new LegoTiles(back, meta, async (i, j) => encodeTile(world, i, j), false);
  const left = -world.sizeX / 4;
  await tiles.loadAround(left, 0, 1000);
  tiles.takeChanges();
  // Bricks only within 10 studs, tops within 1000: the right tile thins.
  tiles.evict(left, 0, 10, 1000);
  let changes = tiles.takeChanges();
  assert.equal(changes.thinned.length, TILE_CHUNKS * TILE_CHUNKS);
  assert.equal(changes.left.length, 0);
  assert.equal(tiles.loadedTiles, 1);
  // A thinned tile is not fetched again for its tops, only for bricks.
  tiles.request(left, 0, 10, 1000);
  assert.equal(tiles.takeChanges().arrived.length, 0);
  // Far away its tops go as well.
  tiles.evict(left, 0, 10, 10);
  changes = tiles.takeChanges();
  assert.equal(changes.left.length, TILE_CHUNKS * TILE_CHUNKS);
});
