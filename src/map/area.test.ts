import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  type AreaFeature,
  areaGridSize,
  buildingStyle,
  compileArea,
  decodeHeights,
  encodeHeights,
  rasterizeSurfaces,
} from './area.ts';
import { AREA_MAP, mapFromQuery } from './binary.ts';
import { BLOCK_IDS, materialOf } from './blocks.ts';
import { latLonToUtm32 } from './geo.ts';
import { getBlock, tileAll } from './model.ts';
import { pieceAt, tilePieces } from './pieces.ts';
import { METERS_PER_BRICK, METERS_PER_STUD, PLATES_PER_BRICK as P } from './scale.ts';
import { SLOPE_PIECES, slopeOf, TOP_FORM } from './slopes.ts';

test('UTM 32 puts the central meridian at 500 km and scales longitude', () => {
  const [e] = latLonToUtm32(48.7, 9);
  assert.ok(Math.abs(e - 500000) < 1e-6);
  const [e1, n1] = latLonToUtm32(48.7, 9.001);
  // 0.001 degrees of longitude at 48.7 N is about 73.5 m.
  assert.ok(Math.abs(e1 - e - 73.5) < 0.5, `${e1 - e}`);
  assert.ok(n1 > 5_390_000 && n1 < 5_400_000);
});

test('height grids round-trip to the centimetre', () => {
  const n = 5;
  const heights = Float32Array.from({ length: n * n }, (_, i) => 430 + Math.sin(i) * 3);
  const back = decodeHeights(encodeHeights(heights, n));
  assert.equal(back.samples, n);
  heights.forEach((h, i) => assert.ok(Math.abs(back.heights[i]! - h) <= 0.006));
});

test('surfaces: later kinds cover earlier ones; lines have their width', () => {
  const size = 64;
  const m = METERS_PER_STUD;
  const features: AreaFeature[] = [
    { kind: 'playground', rings: [[[-5 * m, -5 * m], [5 * m, -5 * m], [5 * m, 5 * m], [-5 * m, 5 * m]]] },
    { kind: 'street', width: 4 * m, line: [[-20 * m, 0], [20 * m, 0]] },
  ];
  const out = rasterizeSurfaces(size, features);
  const at = (x: number, z: number) => out[(z + 32) * size + (x + 32)];
  assert.equal(at(0, 0), BLOCK_IDS.street);
  assert.equal(at(-1, -2), BLOCK_IDS.street);
  assert.equal(at(0, 3), BLOCK_IDS.playground);
  assert.equal(at(0, -4), BLOCK_IDS.playground);
  assert.equal(at(0, 6), BLOCK_IDS.grass);
  assert.equal(at(-25, 0), BLOCK_IDS.grass);
  assert.equal(at(18, 0), BLOCK_IDS.street);
});

test('a compiled area follows the terrain with whole dirt bricks below', () => {
  const half = 6;
  const n = 2 * half + 1;
  // Slope rising 1 m per metre toward the east.
  const heights = Float32Array.from({ length: n * n }, (_, i) => 400 + (i % n));
  const world = compileArea({
    name: 't',
    halfSize: half,
    samples: n,
    heights,
    features: [{ kind: 'sand', rings: [[[-1, -1], [1, -1], [1, 1], [-1, 1]]] }],
    depth: 2,
    headroom: 3,
  });
  assert.equal(world.sizeX, areaGridSize(half));
  tileAll(world);
  const plate = METERS_PER_BRICK / P;
  const topAt = (x: number) => {
    let y = world.height;
    while (y > 0 && getBlock(world, x, y - 1, 0) === BLOCK_IDS.air) y--;
    return y;
  };
  // Two metres further east is two metres higher, within a plate.
  const steps = Math.round(2 / METERS_PER_STUD);
  const rise = (topAt(steps) - topAt(0)) * plate;
  assert.ok(Math.abs(rise - steps * METERS_PER_STUD) < 2 * plate, `${rise}`);
  const t = topAt(0);
  assert.equal(getBlock(world, 0, t - 1, 0), BLOCK_IDS.sand);
  // Sand lies on at least two more sand plates, no earth (REQ-028).
  assert.equal(getBlock(world, 0, t - 2, 0), BLOCK_IDS.sand);
  assert.equal(getBlock(world, 0, t - 3, 0), BLOCK_IDS.sand);
  assert.equal(getBlock(world, 0, 0, 0), BLOCK_IDS.dirt);
  // The highest dirt brick is whole: no surface plate cuts it.
  let y = t - 1;
  while (getBlock(world, 0, y, 0) !== BLOCK_IDS.dirt) y--;
  const brick = pieceAt(world, 0, y, 0, P)!;
  assert.equal(brick.h, P);
  for (let k = brick.y; k < brick.y + P; k++) {
    assert.equal(getBlock(world, 0, k, 0), BLOCK_IDS.dirt);
  }
  assert.equal(world.groundTop, t);
});

test('the area map loads unless ?map= names another map', () => {
  assert.equal(mapFromQuery(''), AREA_MAP);
  assert.equal(mapFromQuery('?map=goldberg'), 'goldberg');
  assert.equal(mapFromQuery('?map=../secret'), AREA_MAP);
});

test('LoD2 building parts become walls, window ribbons and a flat roof', () => {
  const half = 20;
  const n = 2 * half + 1;
  const heights = new Float32Array(n * n).fill(450);
  const m = METERS_PER_STUD;
  // A 12 x 8 stud box, 7.9 m to the eaves (two storeys).
  const ring: Array<[number, number]> = [
    [0, 0],
    [12 * m, 0],
    [12 * m, 8 * m],
    [0, 8 * m],
  ];
  const world = compileArea({
    name: 't',
    halfSize: half,
    samples: n,
    heights,
    features: [],
    buildings: [{ id: 'B', ground: 450, eaves: 457.9, ridge: 457.9, roof: 1000, rings: [ring] }],
    depth: 2,
    headroom: 12,
  });
  const ground = world.groundTop;
  const base = Math.ceil(ground / P) * P;
  const column = (x: number, z: number) => {
    const ids: number[] = [];
    for (let y = base; y < world.height; y++) ids.push(getBlock(world, x, y, z));
    return ids;
  };
  const wallSide = column(5, 0);
  const roofRow = wallSide.lastIndexOf(BLOCK_IDS.roof);
  // About 7.9 m of brick walls and roof, within a brick.
  assert.ok(Math.abs((roofRow + 1) * (METERS_PER_BRICK / P) - 7.9) < METERS_PER_BRICK);
  assert.ok(wallSide.includes(BLOCK_IDS.window), 'window ribbon');
  assert.ok(wallSide.includes(BLOCK_IDS.wall));
  assert.ok(!column(0, 0).includes(BLOCK_IDS.window), 'corners are solid');
  // Hollow inside on a paved floor, under the roof slab.
  const inside = column(5, 4);
  assert.equal(inside[0], BLOCK_IDS.air);
  assert.equal(inside[roofRow], BLOCK_IDS.roof);
  assert.equal(getBlock(world, 5, base - 1, 4), BLOCK_IDS.paved);
  // Outside the outline the ground is untouched.
  assert.equal(getBlock(world, 5, base, -3), BLOCK_IDS.air);
  assert.equal(getBlock(world, 5, ground - 1, -3), BLOCK_IDS.grass);
});

test('water areas are one brick deep and flat (REQ-039)', () => {
  const half = 20;
  const n = 2 * half + 1;
  const m = METERS_PER_STUD;
  const world = compileArea({
    name: 't',
    halfSize: half,
    samples: n,
    heights: new Float32Array(n * n).fill(450),
    features: [
      {
        kind: 'water',
        rings: [
          [
            [0, 0],
            [6 * m, 0],
            [6 * m, 6 * m],
            [0, 6 * m],
          ],
        ],
      },
    ],
    depth: 2,
    headroom: 12,
  });
  const top = world.groundTop;
  for (let y = top - P; y < top; y++) assert.equal(getBlock(world, 3, y, 3), BLOCK_IDS.water);
  assert.notEqual(getBlock(world, 3, top - P - 1, 3), BLOCK_IDS.water);
  assert.equal(getBlock(world, 3, top - 1, -4), BLOCK_IDS.grass);
});

test('single trees and bushes are stamped as bricks (REQ-039)', () => {
  const half = 30;
  const n = 2 * half + 1;
  const m = METERS_PER_STUD;
  const world = compileArea({
    name: 't',
    halfSize: half,
    samples: n,
    heights: new Float32Array(n * n).fill(450),
    features: [
      { kind: 'tree', line: [[0.5 * m, 0.5 * m]] },
      {
        kind: 'scrub',
        rings: [[[-25 * m, -25 * m], [-10 * m, -25 * m], [-10 * m, -10 * m], [-25 * m, -10 * m]]],
      },
    ],
    depth: 2,
    headroom: 40,
  });
  const top = world.groundTop;
  // A wood trunk from the ground (wood plates up to whole bricks,
  // REQ-049), and leaves around it higher up.
  const base = Math.ceil(top / P) * P;
  for (let y = top; y < base; y++) assert.equal(getBlock(world, 0, y, 0), BLOCK_IDS.wood);
  assert.equal(getBlock(world, 0, base, 0), BLOCK_IDS.wood);
  assert.equal(getBlock(world, 0, base + 5 * P, 0), BLOCK_IDS.wood);
  let leaves = 0;
  for (let y = top; y < world.height; y++) {
    for (let x = -6; x <= 6; x++) if (getBlock(world, x, y, 0) === BLOCK_IDS.leaves) leaves++;
  }
  assert.ok(leaves > 20, `${leaves} leaf plates`);
  // One walks under the crown: the air beside the trunk stays free.
  assert.equal(getBlock(world, 2, base + 2 * P, 0), BLOCK_IDS.air);
  // Bushes in the scrub, standing on the ground.
  let bushes = 0;
  for (let z = -25; z < -10; z++) {
    for (let x = -25; x < -10; x++) if (getBlock(world, x, base, z) === BLOCK_IDS.leaves) bushes++;
  }
  assert.ok(bushes > 10, `${bushes} bush columns`);
});

test('a gable roof from LoD2 roof surfaces is built of real slope bricks (REQ-041, REQ-042)', () => {
  const half = 20;
  const n = 2 * half + 1;
  const heights = new Float32Array(n * n).fill(450);
  const m = METERS_PER_STUD;
  // A 12 x 9 stud house, eaves at 5 m, ridge along x at 7 m in the middle
  // (about the 45° of a slope brick).
  const W = 12 * m;
  const D = 9 * m;
  const ring: Array<[number, number]> = [
    [0, 0],
    [W, 0],
    [W, D],
    [0, D],
  ];
  const world = compileArea({
    name: 't',
    halfSize: half,
    samples: n,
    heights,
    features: [],
    buildings: [
      {
        id: 'H',
        ground: 450,
        eaves: 455,
        ridge: 457,
        roof: 3100,
        use: '31001_1010',
        rings: [ring],
        roofs: [
          [
            [0, 0, 455],
            [W, 0, 455],
            [W, D / 2, 457],
            [0, D / 2, 457],
          ],
          [
            [0, D / 2, 457],
            [W, D / 2, 457],
            [W, D, 455],
            [0, D, 455],
          ],
        ],
      },
    ],
    depth: 2,
    headroom: 12,
  });
  const top = (x: number, z: number) => {
    for (let y = world.height - 1; y >= 0; y--) {
      const id = getBlock(world, x, y, z);
      if (id !== BLOCK_IDS.air) return { y, id };
    }
    return null;
  };
  // Across the house (along z): slopes falling to both eaves, the stud
  // row of a slope brick in the middle column, highest at the ridge.
  const slopes = [];
  for (let z = 0; z < 9; z++) slopes.push(slopeOf(top(5, z)!.id));
  assert.equal(slopes[0]!.dir, 3);
  assert.equal(slopes[8]!.dir, 2);
  assert.equal(slopes[4]?.form, TOP_FORM, 'stud row at the ridge');
  // Every slope cell of the roof is part of a real slope brick.
  tilePieces(world, () => 'large', P);
  const depths = new Set(Object.values(SLOPE_PIECES).map((t) => t.depth));
  for (let x = 0; x < 12; x++) {
    for (let z = 0; z < 9; z++) {
      for (let y = 0; y < world.height; y += 1) {
        const c = slopeOf(getBlock(world, x, y, z));
        if (!c || c.form === TOP_FORM) continue;
        const p = pieceAt(world, x, y, z, P)!;
        const depth = c.dir < 2 ? p.w : p.d;
        assert.ok(depths.has(depth), `slope cell ${x},${y},${z} in a ${p.w} x ${p.d} piece`);
      }
    }
  }
  assert.ok([BLOCK_IDS.tile, BLOCK_IDS.roof].includes(materialOf(top(5, 4)!.id) as 7 | 22));
  const ridgeTop = (top(5, 4)!.y + 1) * (METERS_PER_BRICK / P);
  const floor = Math.ceil(world.groundTop / P) * P * (METERS_PER_BRICK / P);
  assert.ok(Math.abs(ridgeTop - floor - 7) < METERS_PER_BRICK, `ridge ${ridgeTop - floor}`);
  // No plain brick in the slope faces next to the ridge.
  for (let z = 0; z < 9; z++) assert.ok(slopeOf(top(5, z)!.id), `roof brick at z ${z}`);
  // The roof hangs one stud over the eaves wall, on no wall.
  const eave = slopeOf(top(5, -1)!.id);
  assert.equal(eave?.dir, 3, 'overhang falls to the south');
  assert.equal(getBlock(world, 5, top(5, -1)!.y - P, -1), BLOCK_IDS.air);
  assert.ok(top(5, 0)!.y < top(5, 2)!.y && top(5, 2)!.y < top(5, 4)!.y);
  // Gable walls under the roof ends: plaster below the roof bricks at x = 0.
  let gy = top(0, 4)!.y;
  while (slopeOf(getBlock(world, 0, gy, 4))) gy -= P;
  assert.equal(getBlock(world, 0, gy, 4), BLOCK_IDS.plaster);
  // Homes are plastered.
  const wall = getBlock(world, 5, Math.ceil(world.groundTop / P) * P, 0);
  assert.ok(wall === BLOCK_IDS.plaster || wall === BLOCK_IDS.window);
});

test('home roofs are red or grey, the same for all parts of a building (REQ-041)', () => {
  const slopes = new Set<number>();
  for (let i = 0; i < 30; i++) slopes.add(buildingStyle('31001_1010', `DEBW${i}`).slope);
  assert.deepEqual([...slopes].sort(), [BLOCK_IDS.roof, BLOCK_IDS.tile].sort());
  for (let i = 0; i < 30; i++) {
    assert.equal(buildingStyle('31001_1010', `DEBW${i}#2`).slope, buildingStyle('31001_1010', `DEBW${i}`).slope);
  }
});

test('roof details: a planted roof, solar panel rows and skylights (REQ-044)', () => {
  const half = 20;
  const n = 2 * half + 1;
  const heights = new Float32Array(n * n).fill(450);
  const m = METERS_PER_STUD;
  const box = (x0: number): Array<[number, number]> => [
    [x0 * m, 0],
    [(x0 + 12) * m, 0],
    [(x0 + 12) * m, 12 * m],
    [x0 * m, 12 * m],
  ];
  const world = compileArea({
    name: 't',
    halfSize: half,
    samples: n,
    heights,
    features: [],
    buildings: [
      {
        id: 'S',
        ground: 450,
        eaves: 456,
        ridge: 458,
        roof: 5000,
        rings: [box(-14)],
        // A misleading mixed roof that the look flattens.
        roofs: [
          [
            [-14 * m, 0, 456],
            [-2 * m, 0, 456],
            [-2 * m, 12 * m, 458],
            [-14 * m, 12 * m, 458],
          ],
        ],
        look: { flat: true, solar: true },
      },
      { id: 'G', ground: 450, eaves: 456, ridge: 456, roof: 1000, rings: [box(2)], look: { roof: 'sedum', skylights: true } },
    ],
    depth: 2,
    headroom: 12,
  });
  const count = (x0: number, x1: number) => {
    const ids = new Map<number, number>();
    for (let x = x0; x < x1; x++) {
      for (let z = 0; z < 12; z++) {
        for (let y = 0; y < world.height; y++) {
          const id = getBlock(world, x, y, z);
          ids.set(id, (ids.get(id) ?? 0) + 1);
        }
      }
    }
    return ids;
  };
  const solar = count(-14, -2);
  const green = count(2, 14);
  assert.ok((solar.get(BLOCK_IDS.solar) ?? 0) > 40, 'rows of solar panels');
  assert.equal([...solar.keys()].filter((id) => id >= 128).length, 0, 'no slope bricks');
  assert.equal(green.get(BLOCK_IDS.solar) ?? 0, 0);
  assert.ok((green.get(BLOCK_IDS.sedum) ?? 0) >= 100, 'planted roof');
  assert.ok((green.get(BLOCK_IDS.roof) ?? 0) === 0, 'no grey roof left');
  // Skylights stand on the roof, above the window ribbons.
  let skylights = 0;
  for (let x = 2; x < 14; x++) {
    for (let z = 0; z < 12; z++) {
      for (let y = 1; y < world.height; y++) {
        if (getBlock(world, x, y, z) === BLOCK_IDS.window && getBlock(world, x, y - 1, z) === BLOCK_IDS.sedum) skylights++;
      }
    }
  }
  assert.ok(skylights >= 2, `${skylights} skylights`);
});

test('a high lattice fence stands around a large sports ground (REQ-043)', () => {
  const half = 30;
  const n = 2 * half + 1;
  const heights = new Float32Array(n * n).fill(450);
  const ring: Array<[number, number]> = [
    [-10, -10],
    [10, -10],
    [10, 10],
    [-10, 10],
  ];
  const world = compileArea({
    name: 't',
    halfSize: half,
    samples: n,
    heights,
    features: [{ kind: 'sport', rings: [ring] }],
    sportFences: { minArea: 300, elements: 5 },
    depth: 2,
    headroom: 12,
  });
  const column = (x: number, z: number) => {
    let fence = 0;
    for (let y = 0; y < world.height; y++) if (getBlock(world, x, y, z) === BLOCK_IDS.fence) fence++;
    return fence;
  };
  let edge = 0;
  for (let x = 0; x < 40; x++) if (column(x, 0) > 0) edge = x;
  assert.ok(Math.abs(edge - 10 / METERS_PER_STUD) < 2, `edge at ${edge}`);
  // Five elements of two bricks on the outline, none inside.
  assert.equal(column(edge, 0), 5 * 2 * P);
  assert.equal(column(0, 0), 0);
});

test('gates leave openings in the sports ground fence (REQ-088)', () => {
  const half = 30;
  const n = 2 * half + 1;
  const ring: Array<[number, number]> = [
    [-10, -10],
    [10, -10],
    [10, 10],
    [-10, 10],
  ];
  const world = compileArea({
    name: 't',
    halfSize: half,
    samples: n,
    heights: new Float32Array(n * n).fill(450),
    features: [{ kind: 'sport', rings: [ring] }],
    // In the middle of the south side and 4 m from the east end.
    sportFences: { minArea: 300, elements: 5, gates: [[0, -10], [6, -10]] },
    depth: 2,
    headroom: 12,
  });
  const fenceAt = (xm: number) => {
    const x = Math.floor(xm / METERS_PER_STUD);
    for (let z = -40; z < 0; z++) {
      for (let y = 0; y < world.height; y++) if (getBlock(world, x, y, z) === BLOCK_IDS.fence) return true;
    }
    return false;
  };
  assert.ok(!fenceAt(0), 'open in the middle');
  assert.ok(!fenceAt(6), 'open 4 m from the end');
  assert.ok(!fenceAt(-0.8) && !fenceAt(0.8), 'about 2 m wide');
  assert.ok(fenceAt(-3) && fenceAt(3) && fenceAt(8.5), 'fence between and beside the gates');
  // The north side stays closed.
  let north = false;
  for (let z = 0; z < 40; z++) for (let y = 0; y < world.height; y++) if (getBlock(world, 0, y, z) === BLOCK_IDS.fence) north = true;
  assert.ok(north);
});

test('more school details: accent row under the windows, raised beds (REQ-051)', () => {
  const half = 20;
  const n = 2 * half + 1;
  const heights = new Float32Array(n * n).fill(450);
  const m = METERS_PER_STUD;
  const world = compileArea({
    name: 't',
    halfSize: half,
    samples: n,
    heights,
    features: [],
    buildings: [
      {
        id: 'E',
        ground: 450,
        eaves: 458,
        ridge: 458,
        roof: 1000,
        rings: [
          [
            [-14 * m, 0],
            [-2 * m, 0],
            [-2 * m, 12 * m],
            [-14 * m, 12 * m],
          ],
        ],
        look: { roof: 'palegreen', accent: 'orange' },
      },
    ],
    beds: [[4 * m, 2 * m, 9.5 * m, 6.5 * m]],
    depth: 2,
    headroom: 12,
  });
  // A wall column: an orange brick directly under the glass of each floor.
  let accents = 0;
  let underGlass = 0;
  for (let y = 0; y + P < world.height; y += 1) {
    if (getBlock(world, -8, y, 0) !== BLOCK_IDS.orange) continue;
    accents++;
    if (getBlock(world, -8, y + 1, 0) === BLOCK_IDS.window || getBlock(world, -8, y + 1, 0) === BLOCK_IDS.orange) underGlass++;
  }
  assert.ok(accents >= P, `${accents} accent plates`);
  assert.equal(underGlass, accents);
  let green = 0;
  for (let y = 0; y < world.height; y++) if (getBlock(world, -8, y, 6) === BLOCK_IDS.palegreen) green++;
  assert.equal(green, P, 'pale green roof brick');
  // The bed: a wooden border one brick high, flowers inside, same height.
  const column = (x: number, z: number, id: number) => {
    let k = 0;
    for (let y = 0; y < world.height; y++) if (getBlock(world, x, y, z) === id) k++;
    return k;
  };
  assert.equal(column(4, 4, BLOCK_IDS.wood), P);
  assert.equal(column(9, 4, BLOCK_IDS.wood), P);
  assert.equal(column(6, 4, BLOCK_IDS.flowers), P);
  assert.equal(column(12, 4, BLOCK_IDS.wood), 0);
});

test('a roof-only structure keeps only its top brick row on corner posts (REQ-052)', () => {
  const half = 20;
  const n = 2 * half + 1;
  const heights = new Float32Array(n * n).fill(450);
  const m = METERS_PER_STUD;
  const world = compileArea({
    name: 't',
    halfSize: half,
    samples: n,
    heights,
    features: [],
    buildings: [
      {
        id: 'C',
        use: '51009_1610',
        ground: 450,
        eaves: 453,
        ridge: 453,
        roof: 1000,
        rings: [
          [
            [0, 0],
            [10 * m, 0],
            [10 * m, 6 * m],
            [0, 6 * m],
          ],
        ],
      },
    ],
    depth: 2,
    headroom: 12,
  });
  const solid = (x: number, z: number) => {
    const ids: number[] = [];
    for (let y = 0; y < world.height; y++) {
      const id = getBlock(world, x, y, z);
      if (id !== BLOCK_IDS.air) ids.push(y);
    }
    return ids;
  };
  // Middle of an edge and the inside: ground, air, then one roof brick.
  const edge = solid(5, 0);
  const middle = solid(5, 3);
  const roofTop = Math.max(...middle);
  assert.deepEqual(edge.slice(-P), middle.slice(-P));
  assert.equal(getBlock(world, 5, roofTop - P, 3), BLOCK_IDS.air);
  assert.equal(getBlock(world, 5, roofTop - P, 0), BLOCK_IDS.air, 'no wall on the outline');
  // A corner post reaches the roof.
  assert.notEqual(getBlock(world, 0, roofTop - P, 0), BLOCK_IDS.air);
});

test('covered walkways from the map file are canopies with posts along them (REQ-052)', () => {
  const half = 20;
  const n = 2 * half + 1;
  const heights = new Float32Array(n * n).fill(450);
  const m = METERS_PER_STUD;
  const world = compileArea({
    name: 't',
    halfSize: half,
    samples: n,
    heights,
    features: [],
    canopies: [
      {
        ring: [
          [0, 0],
          [30 * m, 0],
          [30 * m, 4 * m],
          [0, 4 * m],
        ],
        height: 3,
      },
    ],
    depth: 2,
    headroom: 12,
  });
  const top = (x: number, z: number) => {
    for (let y = world.height - 1; y > 0; y--) if (getBlock(world, x, y, z) !== BLOCK_IDS.air) return y;
    return 0;
  };
  const roof = top(15, 2);
  assert.equal(top(5, 2), roof, 'one flat roof');
  // Posts along the long edge, not only at its ends; open in between.
  let posts = 0;
  for (let x = 1; x < 30; x++) if (getBlock(world, x, roof - P, 0) !== BLOCK_IDS.air) posts++;
  assert.ok(posts >= 1 && posts <= 4, `${posts} posts`);
  assert.equal(getBlock(world, 15, roof - P, 2), BLOCK_IDS.air);
});

test('canopies follow sloping ground and no post stands where walkways cross (REQ-069)', () => {
  const half = 30;
  const n = 2 * half + 1;
  const m = METERS_PER_STUD;
  // Ground rising 3 m over the map from west to east.
  const heights = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) heights[j * n + i] = 450 + (3 * i) / (n - 1);
  const world = compileArea({
    name: 't',
    halfSize: half,
    samples: n,
    heights,
    features: [],
    canopies: [
      // A long walkway west to east and one crossing it north to south.
      { ring: [[-25 * m, -2 * m], [25 * m, -2 * m], [25 * m, 2 * m], [-25 * m, 2 * m]], height: 3 },
      { ring: [[-2 * m, -20 * m], [2 * m, -20 * m], [2 * m, 20 * m], [-2 * m, 20 * m]], height: 3 },
    ],
    depth: 2,
    headroom: 12,
  });
  const ground = (x: number, z: number) => {
    let y = 1;
    while (getBlock(world, x, y, z) !== BLOCK_IDS.air) y++;
    return y;
  };
  const roofOf = (x: number, z: number) => {
    for (let y = world.height - 1; y > 0; y--) if (getBlock(world, x, y, z) !== BLOCK_IDS.air) return y;
    return 0;
  };
  // The terrain under the walkway is not dug out: same as beside it.
  for (const x of [-20, 0, 20]) assert.equal(ground(x, 0), ground(x, 6), `ground at ${x}`);
  // The roof rises with the ground, gently, and keeps its clear height.
  assert.ok(roofOf(20, 0) > roofOf(-20, 0), 'roof rises eastwards');
  for (let x = -23; x < 23; x++) {
    assert.ok(Math.abs(roofOf(x + 1, 0) - roofOf(x, 0)) <= 1, `step at ${x}`);
    assert.ok(roofOf(x, 0) - ground(x, 0) >= 2 * P);
  }
  // Inside the crossing and where the walkways meet, the way is free.
  for (let x = -3; x <= 3; x++) {
    for (let z = -3; z <= 3; z++) assert.equal(getBlock(world, x, ground(x, z), z), BLOCK_IDS.air, `${x},${z}`);
  }
});

test('a building missing from LoD2 is added from the map file (REQ-053)', () => {
  const half = 20;
  const n = 2 * half + 1;
  const heights = new Float32Array(n * n).fill(450);
  const m = METERS_PER_STUD;
  const world = compileArea({
    name: 't',
    halfSize: half,
    samples: n,
    heights,
    features: [],
    extraBuildings: [
      {
        id: 'X',
        use: '31001_3021',
        ring: [
          [0, 0],
          [12 * m, 0],
          [12 * m, 12 * m],
          [0, 12 * m],
        ],
        height: 7.9,
        look: { solar: true },
      },
    ],
    depth: 2,
    headroom: 12,
  });
  let glass = 0;
  let solar = 0;
  for (let x = 0; x < 12; x++) {
    for (let z = 0; z < 12; z++) {
      for (let y = 0; y < world.height; y++) {
        const id = getBlock(world, x, y, z);
        if (id === BLOCK_IDS.window) glass++;
        if (id === BLOCK_IDS.solar) solar++;
      }
    }
  }
  assert.ok(glass > 20, 'window ribbons');
  assert.ok(solar > 10, 'solar panels on the roof');
});
