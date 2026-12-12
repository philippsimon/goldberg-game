import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BUILDINGS } from './buildings.ts';
import { groundTypeAt, SPORT_FIELD, STREET_WIDTH } from './ground.ts';
import { HALF_SIZE } from './world.ts';

test('a street ring surrounds the whole map', () => {
  assert.equal(groundTypeAt(-HALF_SIZE, 0), 'street');
  assert.equal(groundTypeAt(HALF_SIZE - 1, 0), 'street');
  assert.equal(groundTypeAt(0, -HALF_SIZE), 'street');
  assert.equal(groundTypeAt(0, HALF_SIZE - 1), 'street');
  assert.equal(groundTypeAt(-HALF_SIZE, HALF_SIZE - 1), 'street');
  // Just inside the ring the campus begins.
  const inside = -HALF_SIZE + STREET_WIDTH;
  assert.notEqual(groundTypeAt(inside, 0), 'street');
});

test('the red sports field lies in the north-west quadrant', () => {
  const cx = Math.round((SPORT_FIELD.minX + SPORT_FIELD.maxX) / 2);
  const cz = Math.round((SPORT_FIELD.minZ + SPORT_FIELD.maxZ) / 2);
  assert.ok(cx < 0 && cz > 0, 'north-west quadrant');
  assert.equal(groundTypeAt(cx, cz), 'sport');
  assert.equal(groundTypeAt(SPORT_FIELD.minX, SPORT_FIELD.minZ), 'sport');
  // The field must not reach into the street ring.
  assert.ok(SPORT_FIELD.minX >= -HALF_SIZE + STREET_WIDTH);
  assert.ok(SPORT_FIELD.maxZ < HALF_SIZE - STREET_WIDTH);
});

test('spawn is on the paved courtyard and buildings stand off-street', () => {
  assert.equal(groundTypeAt(0, 0), 'paved');
  for (const b of BUILDINGS) {
    for (const [x, z] of [
      [b.minX, b.minZ],
      [b.maxX, b.maxZ],
    ] as const) {
      assert.notEqual(groundTypeAt(x, z), 'street', b.name);
      assert.notEqual(groundTypeAt(x, z), 'sport', b.name);
    }
  }
});

test('untouched areas remain grass', () => {
  assert.equal(groundTypeAt(25, -25), 'grass');
  assert.equal(groundTypeAt(-25, -28), 'grass');
});
