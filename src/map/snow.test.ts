import assert from 'node:assert/strict';
import { test } from 'node:test';

import { seasonFor } from '../season.ts';
import { AIR, BLOCK_IDS, blockShape } from './blocks.ts';
import { createWorld, ensureTiled, getBlock, setBlock } from './model.ts';
import { scatterSnow, snowWhenTiled } from './snow.ts';

test('snow plates lie on grass and flat roofs, not on streets (REQ-064)', () => {
  const world = createWorld(16, 16, 20, 1);
  for (let x = -8; x < 8; x++) {
    for (let z = -8; z < 8; z++) {
      setBlock(world, x, 0, z, x < 0 ? BLOCK_IDS.grass : BLOCK_IDS.street);
      if (x >= 4) for (let y = 1; y <= 3; y++) setBlock(world, x, y, z, BLOCK_IDS.roof);
    }
  }
  const laid = scatterSnow(world, 0, 0, 0.5);
  assert.ok(laid > 20, `${laid} plates`);
  let onGrass = 0;
  let onStreet = 0;
  let onRoof = 0;
  for (let x = -8; x < 8; x++) {
    for (let z = -8; z < 8; z++) {
      if (getBlock(world, x, 1, z) === BLOCK_IDS.snow) (x < 0 ? onGrass++ : onStreet++);
      if (getBlock(world, x, 4, z) === BLOCK_IDS.snow) onRoof++;
    }
  }
  assert.ok(onGrass > 0 && onRoof > 0);
  assert.equal(onStreet, 0);
  assert.equal(blockShape(BLOCK_IDS.snow), 'plate');
  // The same studs again: nothing new, stable pattern.
  assert.equal(scatterSnow(world, 0, 0, 0.5), 0);
  assert.equal(getBlock(world, 0, 2, 0), AIR);
});

test('winter is December to February, overridable (REQ-063)', () => {
  assert.equal(seasonFor(new Date(2026, 11, 12)), 'winter');
  assert.equal(seasonFor(new Date(2026, 6, 1)), 'summer');
  assert.equal(seasonFor(new Date(2026, 6, 1), '?season=winter'), 'winter');
});

test('snow is laid when a chunk is laid out, not before (REQ-064)', () => {
  const world = createWorld(16, 16, 20, 1);
  for (let x = -8; x < 8; x++) for (let z = -8; z < 8; z++) setBlock(world, x, 0, z, BLOCK_IDS.grass);
  // Without a lazy piece layout the caller scatters on arrival.
  assert.equal(snowWhenTiled(world), false);
  let tiled = 0;
  world.tiler = () => tiled++;
  world.chunks[0]!.tiled = false;
  assert.equal(snowWhenTiled(world, 0.5), true);
  const snowCount = () => {
    let n = 0;
    for (let x = -8; x < 8; x++) for (let z = -8; z < 8; z++) if (getBlock(world, x, 1, z) === BLOCK_IDS.snow) n++;
    return n;
  };
  assert.equal(snowCount(), 0);
  ensureTiled(world, 0, 0);
  assert.equal(tiled, 1);
  assert.ok(snowCount() > 20);
  // Only once.
  ensureTiled(world, 0, 0);
  assert.equal(tiled, 1);
});
