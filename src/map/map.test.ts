import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';

import { decodeWorld, encodeWorld } from './binary.ts';
import { BLOCK_IDS } from './blocks.ts';
import { resolveCollision } from './collision.ts';
import {
  compileMap,
  FLOOR_HEIGHT,
  type MapDefinition,
  validateDefinition,
} from './compile.ts';
import { getBlock } from './model.ts';

const def = parse(
  readFileSync(new URL('../../maps/goldberg.yaml', import.meta.url), 'utf8'),
) as MapDefinition;
const world = compileMap(def);
const surfaceY = def.ground.depth - 1;
const west = def.buildings[0]!;

test('ground voxels go ten blocks deep with dirt below the surface', () => {
  assert.equal(def.ground.depth, 10);
  assert.equal(world.groundTop, 10);
  assert.equal(getBlock(world, 0, surfaceY, 0), BLOCK_IDS.paved);
  for (let y = 0; y < surfaceY; y++) {
    assert.equal(getBlock(world, 0, y, 0), BLOCK_IDS.dirt, `depth y=${y}`);
  }
  assert.equal(getBlock(world, 0, world.groundTop, 0), BLOCK_IDS.air);
});

test('surface types match the satellite layout', () => {
  assert.equal(getBlock(world, -32, surfaceY, 0), BLOCK_IDS.street);
  assert.equal(getBlock(world, 0, surfaceY, 31), BLOCK_IDS.street);
  assert.equal(getBlock(world, -18, surfaceY, 17), BLOCK_IDS.sport);
  assert.equal(getBlock(world, 25, surfaceY, -25), BLOCK_IDS.grass);
});

test('buildings stand on the surface with window ribbons and roof', () => {
  const base = world.groundTop;
  const f = west.footprint;
  assert.equal(getBlock(world, f.minX, base, f.minZ), BLOCK_IDS.wall);
  // Window ribbon on a non-corner perimeter block, one per floor.
  const midX = Math.round((f.minX + f.maxX) / 2);
  assert.equal(getBlock(world, midX, base + 1, f.minZ), BLOCK_IDS.window);
  assert.equal(
    getBlock(world, midX, base + FLOOR_HEIGHT + 1, f.minZ),
    BLOCK_IDS.window,
  );
  // Corners stay wall; roof covers the footprint; above the roof is air.
  assert.equal(getBlock(world, f.minX, base + 1, f.minZ), BLOCK_IDS.wall);
  const roofY = base + west.floors * FLOOR_HEIGHT;
  assert.equal(getBlock(world, midX, roofY, f.minZ + 2), BLOCK_IDS.roof);
  assert.equal(getBlock(world, midX, roofY + 1, f.minZ + 2), BLOCK_IDS.air);
  // Building interior is hollow.
  assert.equal(getBlock(world, midX, base, f.minZ + 3), BLOCK_IDS.air);
});

test('binary encoding round-trips exactly', () => {
  const bytes = encodeWorld(world);
  const back = decodeWorld(bytes);
  assert.equal(back.sizeX, world.sizeX);
  assert.equal(back.sizeZ, world.sizeZ);
  assert.equal(back.height, world.height);
  assert.equal(back.groundTop, world.groundTop);
  assert.equal(Buffer.compare(back.data, world.data), 0);
  // RLE should compress the flat world far below raw size.
  assert.ok(bytes.length < world.data.length / 10);
});

test('player collides with walls and slides along them', () => {
  const f = west.footprint;
  const midZ = Math.round((f.minZ + f.maxZ) / 2);
  const outside = f.minX - 2;
  // Head-on into the west wall: blocked on x.
  const hit = resolveCollision(world, outside, midZ, f.minX + 0.5, midZ);
  assert.deepEqual(hit, { x: outside, z: midZ });
  // Diagonal into the wall: slides on z.
  const slide = resolveCollision(
    world,
    outside,
    midZ,
    f.minX + 0.5,
    midZ + 0.7,
  );
  assert.deepEqual(slide, { x: outside, z: midZ + 0.7 });
  // Free movement on the plaza is untouched.
  assert.deepEqual(resolveCollision(world, 0, 0, 1, 1.5), { x: 1, z: 1.5 });
});

test('invalid definitions are rejected', () => {
  const tooHigh: MapDefinition = structuredClone(def);
  tooHigh.buildings[0]!.floors = 10;
  assert.throws(() => validateDefinition(tooHigh), /exceeds map height/);
  const offMap: MapDefinition = structuredClone(def);
  offMap.buildings[0]!.footprint.maxX = 99;
  assert.throws(() => validateDefinition(offMap), /leaves the map/);
});
