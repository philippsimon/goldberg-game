import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';

import { decodeWorld, encodeWorld } from './binary.ts';
import { BLOCK_IDS } from './blocks.ts';
import {
  compileMap,
  FLOOR_HEIGHT,
  type MapDefinition,
  toGrid,
  validateDefinition,
  WINDOW_ROWS,
} from './compile.ts';
import { getBlock } from './model.ts';
import { metersToStuds } from './scale.ts';

const def = parse(
  readFileSync(new URL('../../maps/goldberg.yaml', import.meta.url), 'utf8'),
) as MapDefinition;
const world = compileMap(def);
const grid = toGrid(def);
const surfaceY = grid.ground.depth - 1;
const west = grid.buildings[0]!;
/** Stud coordinate of a real-world meter position. */
const s = metersToStuds;

test('the campus keeps its real size at toy-figure scale', () => {
  // 64 m wide -> 176 studs; 24 m high -> 55 bricks; 3 m street -> 8 studs.
  assert.equal(world.sizeX, 176);
  assert.equal(world.sizeZ, 176);
  assert.equal(world.height, 55);
  assert.equal(grid.ground.streetRing, 8);
});

test('ground voxels go 10 m (23 bricks) deep with dirt below the surface', () => {
  assert.equal(def.ground.depth, 10);
  assert.equal(world.groundTop, 23);
  assert.equal(getBlock(world, 0, surfaceY, 0), BLOCK_IDS.paved);
  for (let y = 0; y < surfaceY; y++) {
    assert.equal(getBlock(world, 0, y, 0), BLOCK_IDS.dirt, `depth y=${y}`);
  }
  assert.equal(getBlock(world, 0, world.groundTop, 0), BLOCK_IDS.air);
});

test('surface types match the satellite layout', () => {
  assert.equal(getBlock(world, s(-32), surfaceY, 0), BLOCK_IDS.street);
  assert.equal(getBlock(world, 0, surfaceY, s(31)), BLOCK_IDS.street);
  assert.equal(getBlock(world, s(-18), surfaceY, s(17)), BLOCK_IDS.sport);
  assert.equal(getBlock(world, s(25), surfaceY, s(-25)), BLOCK_IDS.grass);
});

test('buildings: two 7-brick floors with window ribbons and roof', () => {
  const base = world.groundTop;
  const f = west.footprint;
  assert.equal(getBlock(world, f.minX, base, f.minZ), BLOCK_IDS.wall);
  // Window ribbon on a non-corner perimeter block, one per floor.
  const midX = Math.round((f.minX + f.maxX) / 2);
  for (let floor = 0; floor < west.floors; floor++) {
    for (let row = 0; row < FLOOR_HEIGHT; row++) {
      const expected = WINDOW_ROWS.includes(row)
        ? BLOCK_IDS.window
        : BLOCK_IDS.wall;
      const y = base + floor * FLOOR_HEIGHT + row;
      assert.equal(getBlock(world, midX, y, f.minZ), expected, `y=${y}`);
    }
  }
  // Corners stay wall; roof covers the footprint; above the roof is air.
  assert.equal(getBlock(world, f.minX, base + 2, f.minZ), BLOCK_IDS.wall);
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

test('invalid definitions are rejected', () => {
  const tooHigh: MapDefinition = structuredClone(def);
  tooHigh.buildings[0]!.floors = 10;
  assert.throws(() => validateDefinition(tooHigh), /exceeds map height/);
  const offMap: MapDefinition = structuredClone(def);
  offMap.buildings[0]!.footprint.maxX = 40;
  assert.throws(() => validateDefinition(offMap), /leaves the map/);
});
