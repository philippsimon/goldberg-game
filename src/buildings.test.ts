import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  BUILDINGS,
  FLOOR_HEIGHT,
  generateBuildingBlocks,
  resolveBuildingCollision,
} from './buildings.ts';
import { EDGE_MARGIN, HALF_SIZE } from './world.ts';

const westWing = BUILDINGS[0]!;

test('building footprints stay inside the walkable map', () => {
  for (const b of BUILDINGS) {
    assert.ok(b.minX >= -HALF_SIZE + EDGE_MARGIN, `${b.name} west edge`);
    assert.ok(b.maxX + 1 <= HALF_SIZE - EDGE_MARGIN, `${b.name} east edge`);
    assert.ok(b.minZ >= -HALF_SIZE + EDGE_MARGIN, `${b.name} south edge`);
    assert.ok(b.maxZ + 1 <= HALF_SIZE - EDGE_MARGIN, `${b.name} north edge`);
  }
});

test('the two building footprints do not overlap', () => {
  const [a, b] = [BUILDINGS[0]!, BUILDINGS[1]!];
  const disjoint =
    a.maxX < b.minX || b.maxX < a.minX || a.maxZ < b.minZ || b.maxZ < a.minZ;
  assert.ok(disjoint);
});

test('both buildings have two floors of three blocks each', () => {
  for (const b of BUILDINGS) {
    assert.equal(b.floors, 2, b.name);
  }
  assert.equal(FLOOR_HEIGHT, 3);
});

test('walls and windows sit only on the perimeter, roof covers the footprint', () => {
  const blocks = generateBuildingBlocks(westWing);
  const width = westWing.maxX - westWing.minX + 1;
  const depth = westWing.maxZ - westWing.minZ + 1;
  const roof = blocks.filter((bl) => bl.type === 'roof');
  assert.equal(roof.length, width * depth);
  for (const bl of blocks) {
    if (bl.type === 'roof') {
      assert.equal(bl.y, westWing.floors * FLOOR_HEIGHT);
    } else {
      const onPerimeter =
        bl.x === westWing.minX ||
        bl.x === westWing.maxX ||
        bl.z === westWing.minZ ||
        bl.z === westWing.maxZ;
      assert.ok(onPerimeter, `wall block inside footprint at ${bl.x},${bl.z}`);
      assert.ok(bl.y >= 0 && bl.y < westWing.floors * FLOOR_HEIGHT);
    }
  }
});

test('each floor has a window ribbon but corners stay wall', () => {
  const blocks = generateBuildingBlocks(westWing);
  const windowRows = new Set(
    blocks.filter((bl) => bl.type === 'window').map((bl) => bl.y),
  );
  assert.deepEqual([...windowRows].sort((a, b) => a - b), [1, 4]);
  const cornerBlocks = blocks.filter(
    (bl) => bl.x === westWing.minX && bl.z === westWing.minZ,
  );
  assert.ok(cornerBlocks.length > 0);
  assert.ok(cornerBlocks.every((bl) => bl.type !== 'window'));
});

test('walking into a wall stops, walking elsewhere is unchanged', () => {
  const outsideX = westWing.minX - 2;
  const midZ = (westWing.minZ + westWing.maxZ) / 2;
  // Head-on into the west wall: x is blocked, z unchanged.
  const hit = resolveBuildingCollision(outsideX, midZ, westWing.minX + 1, midZ);
  assert.deepEqual(hit, { x: outsideX, z: midZ });
  // Free movement far from any building is untouched.
  const free = resolveBuildingCollision(10, 10, 11, 12);
  assert.deepEqual(free, { x: 11, z: 12 });
});

test('a diagonal move into a wall slides along it', () => {
  const startX = westWing.minX - 1;
  const startZ = westWing.minZ + 3;
  const result = resolveBuildingCollision(
    startX,
    startZ,
    startX + 0.8,
    startZ + 0.5,
  );
  assert.equal(result.x, startX); // blocked axis
  assert.equal(result.z, startZ + 0.5); // sliding axis
});
