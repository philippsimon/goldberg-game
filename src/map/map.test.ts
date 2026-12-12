import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';

import { decodeWorld, encodeWorld } from './binary.ts';
import { BLOCK_IDS, pieceLayers } from './blocks.ts';
import {
  compileMap,
  FLOOR_HEIGHT,
  type MapDefinition,
  toGrid,
  validateDefinition,
  WINDOW_ROWS,
} from './compile.ts';
import { getBlock } from './model.ts';
import { metersToStuds, PLATES_PER_BRICK as P } from './scale.ts';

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
  // 64 m wide -> 176 studs; 24 m high -> 55 bricks (165 plate layers);
  // 3 m street -> 8 studs.
  assert.equal(world.sizeX, 176);
  assert.equal(world.sizeZ, 176);
  assert.equal(world.height, 55 * P);
  assert.equal(grid.ground.streetRing, 8);
});

test('ground: surface plate on two underlay plates over dirt bricks', () => {
  assert.equal(def.ground.depth, 10);
  // Walking surface stays at 23 bricks (REQ-023, REQ-028).
  assert.equal(world.groundTop, 23 * P);
  const top = world.groundTop;
  const column = (x: number, z: number): number[] =>
    [1, 2, 3].map((d) => getBlock(world, x, top - d, z));
  // Paved yard and street: gravel underlay; grass: earth underlay.
  assert.deepEqual(column(0, 0), [
    BLOCK_IDS.paved,
    BLOCK_IDS.gravel,
    BLOCK_IDS.gravel,
  ]);
  assert.deepEqual(column(s(-32), 0), [
    BLOCK_IDS.street,
    BLOCK_IDS.gravel,
    BLOCK_IDS.gravel,
  ]);
  assert.deepEqual(column(s(-18), s(17)), [
    BLOCK_IDS.sport,
    BLOCK_IDS.gravel,
    BLOCK_IDS.gravel,
  ]);
  assert.deepEqual(column(s(25), s(-25)), [
    BLOCK_IDS.grass,
    BLOCK_IDS.earth,
    BLOCK_IDS.earth,
  ]);
  for (let y = 0; y < top - P; y++) {
    assert.equal(getBlock(world, 0, y, 0), BLOCK_IDS.dirt, `depth y=${y}`);
  }
  assert.equal(getBlock(world, 0, top, 0), BLOCK_IDS.air);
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
      // Each brick row fills three plate layers.
      for (let p = 0; p < P; p++) {
        const y = base + (floor * FLOOR_HEIGHT + row) * P + p;
        assert.equal(getBlock(world, midX, y, f.minZ), expected, `y=${y}`);
      }
    }
  }
  // Corners stay wall; roof covers the footprint; above the roof is air.
  assert.equal(getBlock(world, f.minX, base + 2 * P, f.minZ), BLOCK_IDS.wall);
  const roofY = base + west.floors * FLOOR_HEIGHT * P;
  for (let p = 0; p < P; p++) {
    assert.equal(getBlock(world, midX, roofY + p, f.minZ + 2), BLOCK_IDS.roof);
  }
  assert.equal(getBlock(world, midX, roofY + P, f.minZ + 2), BLOCK_IDS.air);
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
  assert.equal(Buffer.compare(back.shape, world.shape), 0);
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

test('a brick spans three aligned plate layers', () => {
  assert.deepEqual(pieceLayers(BLOCK_IDS.wall, 5, P), [3, 5]);
  assert.deepEqual(pieceLayers(BLOCK_IDS.wall, 6, P), [6, 8]);
  assert.deepEqual(pieceLayers(BLOCK_IDS.dirt, 0, P), [0, 2]);
});

test('ground plates are single layers', () => {
  for (const id of [
    BLOCK_IDS.grass,
    BLOCK_IDS.street,
    BLOCK_IDS.paved,
    BLOCK_IDS.sport,
    BLOCK_IDS.gravel,
    BLOCK_IDS.earth,
  ]) {
    assert.deepEqual(pieceLayers(id, 68, P), [68, 68]);
  }
});

test('every surface type needs a valid underlay', () => {
  const missing: MapDefinition = structuredClone(def);
  delete missing.ground.underlay.grass;
  assert.throws(() => validateDefinition(missing), /missing entry for grass/);
  const wrong: MapDefinition = structuredClone(def);
  wrong.ground.underlay.street = 'wall';
  assert.throws(() => validateDefinition(wrong), /unknown underlay block/);
});
