import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BLOCK_IDS } from '../map/blocks.ts';
import { createWorld, setBlock } from '../map/model.ts';
import { PLATE_HEIGHT } from '../map/scale.ts';
import { slopeId } from '../map/slopes.ts';
import { ATLAS_TILES, type ChunkGeometry } from './chunkMesh.ts';
import {
  buildCoarseGeometry,
  cellSide,
  coarseCell,
  columnSource,
  createColumnTops,
  updateColumnTops,
} from './coarseMesh.ts';
import { squaresWithin, tileOfChunk, tileOfTile } from './levels.ts';

/** 32x32 world: grass ground 3 layers high, a 4x4 roofed tower 12 high. */
function sample() {
  const world = createWorld(32, 32, 20, 3);
  for (let x = -16; x < 16; x++) {
    for (let z = -16; z < 16; z++) {
      setBlock(world, x, 0, z, BLOCK_IDS.dirt);
      setBlock(world, x, 1, z, BLOCK_IDS.earth);
      setBlock(world, x, 2, z, BLOCK_IDS.grass);
    }
  }
  for (let x = 0; x < 4; x++) {
    for (let z = 0; z < 4; z++) {
      for (let y = 3; y < 9; y++) setBlock(world, x, y, z, BLOCK_IDS.wall);
      for (let y = 9; y < 12; y++) setBlock(world, x, y, z, BLOCK_IDS.roof);
    }
  }
  return world;
}

const upFaces = (g: ChunkGeometry) => {
  let n = 0;
  for (let i = 1; i < g.normals.length; i += 3) if (g.normals[i] === 1) n++;
  return n / 4;
};

test('column tops record height, top block and side block', () => {
  const world = sample();
  const tops = createColumnTops(world);
  assert.equal(tops.top(11, 11), 3);
  assert.equal(tops.topId(11, 11), BLOCK_IDS.grass);
  assert.equal(tops.top(17, 17), 12);
  assert.equal(tops.topId(17, 17), BLOCK_IDS.roof);
  assert.equal(tops.sideId(17, 17), BLOCK_IDS.wall);
  setBlock(world, -5, 2, -5, BLOCK_IDS.air);
  updateColumnTops(tops, world, 11, 11, 11, 11);
  assert.equal(tops.top(11, 11), 2);
});

test('a coarse cell takes the highest column and the main top block', () => {
  const tops = createColumnTops(sample());
  // Grid (16, 16) is world (0, 0): an 8x8 cell around the tower corner.
  const cell = coarseCell(tops, 16, 16, 8)!;
  assert.equal(cell.max, 12);
  assert.equal(cell.min, 3);
  assert.equal(cell.topId, BLOCK_IDS.roof);
  assert.equal(cell.sideId, BLOCK_IDS.wall);
  const open = coarseCell(tops, 0, 0, 8)!;
  assert.deepEqual([open.max, open.min, open.topId], [3, 3, BLOCK_IDS.grass]);
});

test('coarse tiles draw one top per cell and skip finer cells', () => {
  const tops = createColumnTops(sample());
  const all = buildCoarseGeometry(tops, 0, 0, 32, 8);
  assert.equal(upFaces(all), 16);
  const maxY = Math.max(...all.positions.filter((_, i) => i % 3 === 1));
  assert.ok(Math.abs(maxY - 12 * PLATE_HEIGHT) < 1e-9);
  const skipped = buildCoarseGeometry(tops, 0, 0, 32, 8, (gx, gz) => gx === 16 && gz === 16);
  assert.equal(upFaces(skipped), 15);
  // Next to the skipped tower cell the sides reach down to the ground.
  const minY = Math.min(...skipped.positions.filter((_, i) => i % 3 === 1));
  assert.ok(minY <= 3 * PLATE_HEIGHT);
});

test('level squares are listed nearest first within the radius', () => {
  const near = squaresWithin(1648, 1648, 16, 0, 0, 64);
  assert.ok(near.length > 40 && near.length < 81);
  assert.equal(near[0]!.distance, 0);
  for (let k = 1; k < near.length; k++) {
    assert.ok(near[k]!.distance >= near[k - 1]!.distance);
    assert.ok(near[k]!.distance <= 64);
  }
  assert.equal(squaresWithin(1648, 1648, 256, 0, 0, Infinity).length, 49);
  assert.equal(tileOfChunk(5, 9, 64), '1,2');
  assert.equal(tileOfTile(5, 9, 64, 256), '1,2');
});

test('a roof overhang over air does not raise the column (REQ-041)', () => {
  const world = sample();
  // A slope brick one stud outside the tower, floating at the roof.
  for (let y = 9; y < 12; y++) setBlock(world, 4, y, 0, slopeId(0, 0, 1));
  const tops = createColumnTops(world);
  assert.equal(tops.top(20, 16), 3);
  assert.equal(tops.topId(20, 16), BLOCK_IDS.grass);
});

test('coarse sides of a hollow house show its walls, not its roof (REQ-041)', () => {
  const world = createWorld(32, 32, 20, 3);
  for (let x = 0; x < 4; x++) {
    for (let z = 0; z < 4; z++) {
      const edge = x === 0 || z === 0 || x === 3 || z === 3;
      for (let y = 3; y < 9; y++) if (edge) setBlock(world, x, y, z, BLOCK_IDS.plaster);
      for (let y = 9; y < 12; y++) setBlock(world, x, y, z, BLOCK_IDS.tile);
    }
  }
  setBlock(world, 1, 12, 1, BLOCK_IDS.tile); // the inner column is highest
  const tops = createColumnTops(world);
  // A cell holding the house's corner and its inner column (1, 1).
  assert.equal(tops.sideId(17, 17), BLOCK_IDS.tile);
  assert.equal(coarseCell(tops, 16, 16, 2)!.sideId, BLOCK_IDS.plaster);
});

test('tall coarse sides are split into bands of their blocks (REQ-037)', () => {
  const world = createWorld(32, 32, 30, 3);
  for (let x = -16; x < 16; x++) for (let z = -16; z < 16; z++) setBlock(world, x, 2, z, BLOCK_IDS.grass);
  for (let x = 0; x < 2; x++) {
    for (let z = 0; z < 2; z++) {
      for (let y = 3; y < 18; y++) setBlock(world, x, y, z, y >= 6 && y < 12 ? BLOCK_IDS.window : BLOCK_IDS.wall);
      for (let y = 18; y < 21; y++) setBlock(world, x, y, z, BLOCK_IDS.roof);
    }
  }
  const tops = createColumnTops(world);
  const materials = (g: ChunkGeometry) => {
    const ids = new Set<number>();
    for (let k = 0; k < g.normals.length / 3; k++) {
      if (g.normals[k * 3 + 1] !== 0) continue; // sides only
      ids.add(Math.floor(g.uvs[k * 2]! * ATLAS_TILES + 1e-6));
    }
    return ids;
  };
  const plain = materials(buildCoarseGeometry(columnSource(tops), 16, 16, 2, 2));
  const banded = materials(buildCoarseGeometry(columnSource(tops, world), 16, 16, 2, 2));
  assert.deepEqual([...plain], [BLOCK_IDS.wall]);
  assert.ok(banded.has(BLOCK_IDS.window) && banded.has(BLOCK_IDS.wall), [...banded].join());
});

test('single windows keep window rows on coarse walls (REQ-055)', () => {
  const world = createWorld(32, 32, 16, 1);
  // A wall along x = 0 with a window in every third column at layer 4.
  for (let z = 0; z < 32; z++) {
    for (let y = 0; y < 8; y++) {
      const glass = y === 4 && z % 3 === 1;
      setBlock(world, -16, y, z - 16, glass ? BLOCK_IDS.window : BLOCK_IDS.plaster);
    }
  }
  const at = (gz: number, y: number) => cellSide(world, 0, gz, 4, y);
  const row = [0, 4, 8, 12, 16, 20, 24, 28].map((gz) => at(gz, 4));
  const windows = row.filter((id) => id === BLOCK_IDS.window).length;
  assert.ok(windows >= 3 && windows <= 5, `${windows} of 8 cells show a window`);
  assert.equal(at(0, 2), BLOCK_IDS.plaster, 'no window below');
});

test('distance levels leave out the water tower, its model stands in (REQ-079)', () => {
  const world = createWorld(64, 64, 120, 3);
  for (let x = -32; x < 32; x++) for (let z = -32; z < 32; z++) for (let y = 0; y < 3; y++) setBlock(world, x, y, z, BLOCK_IDS.grass);
  for (let y = 3; y < 100; y++) setBlock(world, 0, y, 0, BLOCK_IDS.wall);
  for (let y = 3; y < 100; y++) setBlock(world, 20, y, 20, BLOCK_IDS.wall);
  world.waterTower = { x: 0, z: 0, base: 3, door: 0 };
  const tops = createColumnTops(world);
  // Grid (32, 32) is world (0, 0).
  assert.equal(tops.top(32, 32), 3);
  assert.equal(tops.top(52, 52), 100, 'other columns keep their height');
});
