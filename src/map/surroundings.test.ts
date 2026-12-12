import assert from 'node:assert/strict';
import { test } from 'node:test';

import { plateLayerOf } from './area.ts';
import { BLOCK_IDS, materialOf } from './blocks.ts';
import { METERS_PER_STUD } from './scale.ts';
import { slopeOf } from './slopes.ts';
import {
  addToOverview,
  createOverview,
  decodeHeightGrid,
  decodeOverview,
  decodeTile,
  DUPLO_PLATES,
  DUPLO_STUDS,
  duploPartner,
  encodeHeightGrid,
  encodeOverview,
  encodeTile,
  generateTile,
  gridHeight,
  indexSources,
  plantHeights,
  sideBlockOf,
  type SurroundingsSource,
  TILE_CELLS,
  TILE_STUDS,
  tilesPerSide,
  toDuplo,
} from './surroundings.ts';

/** A small map: two tiles per side, toy-brick area of 64 studs. */
function source(extra: Partial<SurroundingsSource> = {}): SurroundingsSource {
  const halfStuds = TILE_STUDS;
  const halfM = Math.ceil(halfStuds * METERS_PER_STUD) + 2;
  const samples = halfM + 1;
  const heights = new Float32Array(samples * samples);
  // Slope rising 1 m per 10 m to the east.
  for (let j = 0; j < samples; j++) {
    for (let i = 0; i < samples; i++) heights[j * samples + i] = 400 + (i * 2 - halfM) / 10;
  }
  return {
    halfStuds,
    innerHalfStuds: 32,
    grid: { samples, step: 2, heights },
    features: [],
    buildings: [],
    toPlates: plateLayerOf(2, 380),
    ...extra,
  };
}

test('height grid files round-trip to a decimetre', () => {
  const heights = Float32Array.from([400, 400.04, 401.26, 399.9]);
  const back = decodeHeightGrid(encodeHeightGrid({ samples: 2, step: 2, heights }));
  assert.equal(back.step, 2);
  back.heights.forEach((h, i) => assert.ok(Math.abs(h - heights[i]!) <= 0.051));
  assert.ok(Math.abs(gridHeight(back, 0, 0) - 400.3) < 0.06, 'bilinear centre');
});

test('terrain becomes whole Duplo bricks and the inner area stays empty', () => {
  const src = source();
  assert.equal(tilesPerSide(src.halfStuds), 2);
  const tile = generateTile(src, indexSources(src), 0, 0);
  for (let c = 0; c < tile.ground.length; c++) {
    if (tile.topId[c] === 0) continue;
    assert.equal(tile.ground[c]! % DUPLO_PLATES, 0);
  }
  // Cell at the tile's north-east corner touches the toy-brick area
  // (studs -32..32 around the centre): left empty.
  const n = TILE_CELLS;
  const innerCell = (n - 1) * n + (n - 1);
  assert.equal(tile.topId[innerCell], 0);
  // Far from it: grass, and the ground rises to the east.
  assert.equal(tile.topId[0], BLOCK_IDS.grass);
  assert.ok(tile.ground[n - 40]! > tile.ground[0]!);
  assert.equal(toDuplo(13), 12);
  assert.equal(toDuplo(15), 18);
});

test('buildings become solid roof blocks at their height and forests grow trees', () => {
  const m = METERS_PER_STUD * DUPLO_STUDS;
  // A 10 x 10 cell building in the south-west of tile (0, 0), 12 m high.
  const at = (cells: number) => cells * m - TILE_STUDS * METERS_PER_STUD;
  const ring: Array<[number, number]> = [
    [at(10), at(10)],
    [at(20), at(10)],
    [at(20), at(20)],
    [at(10), at(20)],
  ];
  const forest: Array<[number, number]> = [
    [at(40), at(40)],
    [at(80), at(40)],
    [at(80), at(80)],
    [at(40), at(80)],
  ];
  const src = source({
    buildings: [{ g: 380, h: 12, r: [ring] }],
    features: [{ kind: 'forest', rings: [forest] }],
  });
  const tile = generateTile(src, indexSources(src), 0, 0);
  const n = TILE_CELLS;
  const c = 15 * n + 15;
  assert.equal(tile.topId[c], BLOCK_IDS.roof);
  assert.equal(tile.top[c], Math.max(toDuplo(src.toPlates(392)), tile.ground[c]! + DUPLO_PLATES));
  // Forests (REQ-039): forest floor, and trees on a jittered grid.
  for (let z = 41; z < 79; z++) {
    for (let x = 41; x < 79; x++) assert.equal(tile.topId[z * n + x], BLOCK_IDS.moss);
  }
  const inForest = tile.plants.filter((p) => p.cx >= 40 && p.cx < 80 && p.cz >= 40 && p.cz < 80);
  assert.equal(inForest.length, tile.plants.length);
  // 40 x 40 cells of 1.46 m, one tree per 3 x 3 cells at 85 %.
  assert.ok(inForest.length > 120 && inForest.length < 180, `${inForest.length} trees`);
  assert.ok(inForest.every((p) => p.kind === 'tree'));
  // Trunks block, crowns stand above them.
  const heights = plantHeights(tile);
  const t = inForest[0]!;
  const k = t.cz * n + t.cx;
  assert.equal(heights.solidId[k], BLOCK_IDS.wood);
  assert.ok(heights.solid[k]! >= tile.top[k]! + 3 * DUPLO_PLATES);
  assert.ok(heights.canopy[k]! > heights.solid[k]!);
});

test('pitched roofs become Duplo slope bricks 2 x 2 x 2 (REQ-041)', () => {
  const m = METERS_PER_STUD * DUPLO_STUDS;
  const at = (cells: number) => cells * m - TILE_STUDS * METERS_PER_STUD;
  // A house of 10 x 7 cells with a 45° gable roof whose ridge runs
  // east-west over the middle of row 13.
  const ring: Array<[number, number]> = [
    [at(10), at(10)],
    [at(20), at(10)],
    [at(20), at(17)],
    [at(10), at(17)],
  ];
  const eaves = 386;
  const ridge = eaves + 3.5 * m;
  const src = source({
    buildings: [
      {
        g: 380,
        h: 9,
        r: [ring],
        u: '31001_1010',
        i: 'DEBW1',
        p: [
          [[at(10), at(10), eaves], [at(20), at(10), eaves], [at(20), at(13.5), ridge], [at(10), at(13.5), ridge]],
          [[at(10), at(13.5), ridge], [at(20), at(13.5), ridge], [at(20), at(17), eaves], [at(10), at(17), eaves]],
        ],
      },
    ],
  });
  const tile = decodeTile(encodeTile(generateTile(src, indexSources(src), 0, 0)));
  const n = TILE_CELLS;
  const cell = (z: number) => z * n + 15;
  assert.equal(slopeOf(tile.topId[cell(10)]!)?.dir, 3, 'south half falls to the south');
  assert.equal(slopeOf(tile.topId[cell(16)]!)?.dir, 2, 'north half falls to the north');
  // One course of two Duplo layers per cell towards the ridge.
  assert.equal(tile.top[cell(11)]! - tile.top[cell(10)]!, 2 * DUPLO_PLATES);
  assert.equal(tile.top[cell(12)]! - tile.top[cell(11)]!, 2 * DUPLO_PLATES);
  assert.equal(tile.top[cell(15)]! - tile.top[cell(16)]!, 2 * DUPLO_PLATES);
  assert.ok([BLOCK_IDS.tile, BLOCK_IDS.roof].includes(materialOf(tile.topId[cell(10)]!) as 7 | 22));
  // From afar the sides under a slope roof are walls.
  assert.equal(sideBlockOf(tile.topId[cell(10)]!), BLOCK_IDS.wall);
});

test('flat pitched roofs that slope bricks would raise too high step in plain bricks', () => {
  const m = METERS_PER_STUD * DUPLO_STUDS;
  const at = (cells: number) => cells * m - TILE_STUDS * METERS_PER_STUD;
  const ring: Array<[number, number]> = [
    [at(10), at(10)],
    [at(20), at(10)],
    [at(20), at(17)],
    [at(10), at(17)],
  ];
  // About 22°: 1.4 m rise over 3.5 cells.
  const eaves = 386;
  const ridge = eaves + 0.4 * 3.5 * m;
  const src = source({
    buildings: [
      {
        g: 380,
        h: 7.5,
        r: [ring],
        u: '31001_1010',
        i: 'DEBW1',
        p: [
          [[at(10), at(10), eaves], [at(20), at(10), eaves], [at(20), at(13.5), ridge], [at(10), at(13.5), ridge]],
          [[at(10), at(13.5), ridge], [at(20), at(13.5), ridge], [at(20), at(17), eaves], [at(10), at(17), eaves]],
        ],
      },
    ],
  });
  const tile = decodeTile(encodeTile(generateTile(src, indexSources(src), 0, 0)));
  const n = TILE_CELLS;
  let highest = 0;
  for (let z = 10; z < 17; z++) {
    const c = z * n + 15;
    assert.equal(tile.topId[c], BLOCK_IDS.roof, `row ${z} is a plain roof brick`);
    highest = Math.max(highest, tile.top[c]!);
  }
  // No higher than one Duplo brick above the real ridge.
  assert.ok(highest <= src.toPlates(ridge) + DUPLO_PLATES, `${highest} vs ${src.toPlates(ridge)}`);
});

test('single trees, tree rows and scrub become plants (REQ-039)', () => {
  const m = METERS_PER_STUD * DUPLO_STUDS;
  const at = (cells: number) => cells * m - TILE_STUDS * METERS_PER_STUD;
  const src = source({
    features: [
      { kind: 'tree', line: [[at(10.5), at(10.5)]], conifer: true },
      { kind: 'treerow', line: [[at(10), at(30)], [at(60), at(30)]] },
      {
        kind: 'scrub',
        rings: [[[at(40), at(60)], [at(60), at(60)], [at(60), at(80)], [at(40), at(80)]]],
      },
    ],
  });
  const tile = generateTile(src, indexSources(src), 0, 0);
  const single = tile.plants.find((p) => p.cx === 10 && p.cz === 10);
  assert.equal(single?.kind, 'conifer');
  // 50 cells = 73 m, a tree every 7 m.
  const row = tile.plants.filter((p) => p.cz === 30);
  assert.equal(row.length, 10);
  const bushes = tile.plants.filter((p) => p.kind === 'bush');
  assert.ok(bushes.length > 10, `${bushes.length} bushes`);
  const h = plantHeights(tile);
  const b = bushes[0]!;
  assert.equal(h.solidId[b.cz * TILE_CELLS + b.cx], BLOCK_IDS.leaves);
  assert.equal(h.canopy[b.cz * TILE_CELLS + b.cx], 0);
});

test('tiles and the overview round-trip through their files', () => {
  const src = source({ buildings: [] });
  const tile = generateTile(src, indexSources(src), 1, 0);
  const back = decodeTile(encodeTile(tile));
  assert.deepEqual(back.ground, tile.ground);
  assert.deepEqual(back.top, tile.top);
  assert.deepEqual(back.topId, tile.topId);
  tile.plants.push({ cx: 3, cz: 200, kind: 'bush', variant: 9 });
  assert.deepEqual(decodeTile(encodeTile(tile)).plants, tile.plants);
  tile.plants.pop();
  const ov = createOverview(src.halfStuds);
  addToOverview(ov, tile, 1, 0);
  const ovBack = decodeOverview(encodeOverview(ov));
  assert.equal(ovBack.size, (2 * src.halfStuds) / 32);
  // The overview block over the tile's first cells holds their range.
  const o = 0 * ov.size + 16;
  assert.equal(ovBack.topId[o], BLOCK_IDS.grass);
  assert.ok(ovBack.max[o]! >= ovBack.min[o]!);
  let max = -Infinity;
  for (let z = 0; z < 8; z++) for (let x = 0; x < 8; x++) max = Math.max(max, tile.top[z * TILE_CELLS + x]!);
  assert.equal(ovBack.max[o], max);
});

test('railway tracks are a gravel bed with a rail strip (REQ-039, REQ-040)', () => {
  const m = METERS_PER_STUD * DUPLO_STUDS;
  const at = (cells: number) => cells * m - TILE_STUDS * METERS_PER_STUD;
  const y = at(50.5);
  const src = source({
    features: [
      { kind: 'railbed', width: 3.2, line: [[at(10), y], [at(90), y]] },
      { kind: 'rail', width: 0.4, line: [[at(10), y - 0.75], [at(90), y - 0.75]] },
      { kind: 'rail', width: 0.4, line: [[at(10), y + 0.75], [at(90), y + 0.75]] },
    ],
  });
  const tile = generateTile(src, indexSources(src), 0, 0);
  // Across the track: grass, gravel, rail, gravel, grass.
  const column = [48, 49, 50, 51, 52].map((z) => tile.topId[z * TILE_CELLS + 40]);
  const { grass: g, gravel: b, rail: r } = BLOCK_IDS;
  assert.deepEqual(column, [g, b, r, b, g]);
});

test('Duplo cells join into staggered 2 x 4 bricks (REQ-040)', () => {
  assert.equal(DUPLO_STUDS, 4);
  assert.deepEqual(duploPartner(4, 7, 0), [5, 7]);
  assert.deepEqual(duploPartner(5, 7, 0), [4, 7]);
  assert.deepEqual(duploPartner(4, 7, 1), [4, 6]);
  assert.deepEqual(duploPartner(4, 6, 1), [4, 7]);
});

test('roof-only structures are left out of the Duplo surroundings (REQ-052)', () => {
  const m = METERS_PER_STUD * DUPLO_STUDS;
  const at = (cells: number) => cells * m - TILE_STUDS * METERS_PER_STUD;
  const ring: Array<[number, number]> = [
    [at(10), at(10)],
    [at(20), at(10)],
    [at(20), at(20)],
    [at(10), at(20)],
  ];
  const src = source({ buildings: [{ g: 380, h: 3, r: [ring], u: '51009_1610' }] });
  const tile = generateTile(src, indexSources(src), 0, 0);
  assert.notEqual(tile.topId[15 * TILE_CELLS + 15], BLOCK_IDS.roof);
});
