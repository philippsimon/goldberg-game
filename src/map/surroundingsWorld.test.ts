import assert from 'node:assert/strict';
import { test } from 'node:test';

import { combinedSource } from '../render/surroundingsSource.ts';
import { createColumnTops } from '../render/coarseMesh.ts';
import { plateLayerOf } from './area.ts';
import { BLOCK_IDS } from './blocks.ts';
import { DuploChunks } from './duploChunks.ts';
import { createWorld, getBlock, hasColumn, setBlock } from './model.ts';
import { removePiece } from './pieces.ts';
import { METERS_PER_STUD } from './scale.ts';
import {
  addToOverview,
  createOverview,
  encodeTile,
  generateTile,
  indexSources,
  type SurroundingsSource,
  TILE_STUDS,
} from './surroundings.ts';
import { SurroundingsWorld } from './surroundingsWorld.ts';

/** Flat surroundings, two tiles per side, toy-brick area 64 studs wide. */
function setup(features: SurroundingsSource['features'] = []) {
  const halfStuds = TILE_STUDS;
  const halfM = Math.ceil(halfStuds * METERS_PER_STUD) + 2;
  const samples = halfM + 1;
  const src: SurroundingsSource = {
    halfStuds,
    innerHalfStuds: 32,
    grid: { samples, step: 2, heights: new Float32Array(samples * samples).fill(400) },
    features,
    buildings: [],
    toPlates: plateLayerOf(2, 380),
  };
  const index = indexSources(src);
  const overview = createOverview(halfStuds);
  const files = new Map<string, Uint8Array>();
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < 2; i++) {
      const tile = generateTile(src, index, i, j);
      addToOverview(overview, tile, i, j);
      files.set(`${i},${j}`, encodeTile(tile));
    }
  }
  const loads: string[] = [];
  const sur = new SurroundingsWorld(
    { halfStuds, innerHalfStuds: 32, tilesPerSide: 2, tiles: [...files.keys()], hash: '' },
    overview,
    async (i, j) => {
      loads.push(`${i},${j}`);
      return files.get(`${i},${j}`)!;
    },
  );
  return { sur, loads, ground: Math.round(src.toPlates(400) / 6) * 6 };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

test('tiles load on demand, answer cell tops, and are released far away', async () => {
  const { sur, loads, ground } = setup();
  assert.equal(sur.topAt(-400, -400), null, 'not loaded yet');
  await settle();
  assert.deepEqual(loads, ['0,0']);
  assert.equal(sur.topAt(-400, -400), ground);
  assert.equal(sur.ready(0, 0, 100, 100), true);
  assert.equal(sur.ready(0, 0, TILE_STUDS + 10, 10), false, 'neighbour requested');
  await settle();
  assert.equal(sur.loadedTiles, 2);
  sur.evict(-400, -400, 100);
  assert.equal(sur.loadedTiles, 1);
});

test('coarse cells combine the voxel world in the middle with the surroundings', async () => {
  const { sur, ground } = setup();
  const world = createWorld(64, 64, 120, 10);
  for (let x = -32; x < 32; x++) {
    for (let z = -32; z < 32; z++) for (let y = 0; y < 10; y++) setBlock(world, x, y, z, BLOCK_IDS.sport);
  }
  const source = combinedSource(createColumnTops(world), sur);
  const mid = TILE_STUDS; // Map grid coordinate of the centre.
  // Inside the voxel world: its own column tops.
  assert.deepEqual(source.cell(mid, mid, 2)?.topId, BLOCK_IDS.sport);
  // Far view cells come from the overview without loading tiles.
  assert.equal(source.ready(0, 0, 1024, 32), true);
  assert.equal(source.cell(0, 0, 32)?.max, ground);
  // Finer cells outside need their tile.
  assert.equal(source.ready(0, 0, 64, 2), false);
  await settle();
  assert.equal(source.ready(0, 0, 64, 2), true);
  assert.equal(source.cell(0, 0, 2)?.topId, BLOCK_IDS.grass);
});

test('surroundings water is one Duplo brick deep and can be walked into (REQ-039)', async () => {
  const m = METERS_PER_STUD;
  // A pond around world (-400, -400) studs.
  const pond: Array<[number, number]> = [
    [-410 * m, -410 * m],
    [-390 * m, -410 * m],
    [-390 * m, -390 * m],
    [-410 * m, -390 * m],
  ];
  const { sur, ground } = setup([{ kind: 'water', rings: [pond] }]);
  sur.topAt(-400, -400);
  await settle();
  assert.equal(sur.topAt(-400, -400), ground - 6);
  assert.equal(sur.waterAt(-400, -400), true);
  assert.equal(sur.topAt(-300, -300), ground);
  assert.equal(sur.waterAt(-300, -300), false);
});

test('coarse boxes show seams only between Duplo bricks (REQ-040)', async () => {
  const { sur, ground } = setup();
  // Map grid corner of an even cell far from the toy-brick area.
  const gx = 64;
  const gz = 64;
  sur.topAt(gx - sur.halfStuds, gz - sur.halfStuds);
  await settle();
  const alongX = (ground / 6 - 1) % 2 === 0;
  // A 2-stud box inside one cell: its inner edges are joined.
  assert.equal(sur.joined(gx, gz, 2), 2 | 8);
  // A whole cell: joined only towards its 2 x 4 partner.
  assert.equal(sur.joined(gx, gz, 4), alongX ? 2 : 8);
  assert.equal(sur.joined(gx + 4, gz + 4, 4), alongX ? 1 : 4);
  // Big boxes keep every seam.
  assert.equal(sur.joined(gx, gz, 8), 0);
});

test('changed Duplo chunks are kept and show their new tops from afar (REQ-040)', async () => {
  const { sur, ground } = setup();
  const world = createWorld(64, 64, 400, ground);
  const duplo = new DuploChunks(sur, 32);
  world.outer = duplo;
  // World column (-400, -400): load its tiles, then its chunk exists.
  sur.topAt(-400, -400);
  await settle();
  for (let i = 0; i < 4; i++) {
    duplo.chunk(Math.floor((-400 + 32) / 16), Math.floor((-400 + 32) / 16));
    await settle();
  }
  assert.ok(hasColumn(world, -400, -400));
  assert.equal(getBlock(world, -400, ground - 1, -400), BLOCK_IDS.grass);
  const removed = removePiece(world, -400, ground - 1, -400, 3)!;
  duplo.edited(world, removed.x, removed.z, removed.x + removed.w - 1, removed.z + removed.d - 1);
  const g = -400 + sur.halfStuds;
  assert.equal(sur.cellAt(g, g)?.top, ground - 6);
  assert.equal(sur.cellAt(g, g)?.topId, BLOCK_IDS.earth);
  // Far away, untouched chunks go; the changed one stays.
  duplo.chunk(Math.floor((-300 + 32) / 16), Math.floor((-400 + 32) / 16));
  const before = duplo.size;
  duplo.evict(400, 400, 64);
  assert.equal(duplo.size, 1);
  assert.ok(before > 1);
});
