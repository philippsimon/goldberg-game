import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  classifyGround,
  decodeGround,
  encodeGround,
  GROUND,
  PHOTO_PX,
  placeBushes,
  placeTrees,
} from './ground.ts';

/** Photo pixels for `s` x `s` cells, each cell one RGBI colour (plus optional noise). */
function photo(s: number, cell: (x: number, z: number) => [number, number, number, number], noise = 0): Uint8Array {
  const w = s * PHOTO_PX;
  const px = new Uint8Array(w * w * 4);
  for (let y = 0; y < w; y++) {
    for (let x = 0; x < w; x++) {
      const c = cell(Math.floor(x / PHOTO_PX), Math.floor(y / PHOTO_PX));
      const n = noise && (x * 7 + y * 13) % 3 === 0 ? noise : 0;
      px.set([c[0], c[1], c[2], Math.max(0, Math.min(255, c[3] - n))], (y * w + x) * 4);
    }
  }
  return px;
}

test('aerial photo cells become lawn, trees, paving and sand (REQ-045)', () => {
  const s = 8;
  const lawn = classifyGround(photo(s, () => [80, 120, 60, 200]), s);
  assert.ok(lawn.every((c) => c === GROUND.grass));
  const crowns = classifyGround(photo(s, () => [50, 80, 40, 190], 120), s);
  assert.ok(crowns.every((c) => c === GROUND.tree));
  const road = classifyGround(photo(s, () => [120, 120, 125, 110]), s);
  assert.ok(road.every((c) => c === GROUND.paved));
  const sand = classifyGround(photo(s, () => [220, 200, 160, 190]), s);
  assert.ok(sand.every((c) => c === GROUND.sand));
});

test('photo trees keep their spacing and the ground file round-trips (REQ-045)', () => {
  const s = 41;
  const classes = new Uint8Array(s * s).fill(GROUND.tree);
  const trees = placeTrees(classes, s, 5);
  assert.ok(trees.length > 20);
  for (const [i, a] of trees.entries()) {
    for (const b of trees.slice(i + 1)) assert.ok((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 >= 25);
  }
  assert.deepEqual(placeTrees(classes, s, 5), trees);
  const back = decodeGround(encodeGround(classes, s));
  assert.equal(back.samples, s);
  assert.deepEqual(back.classes, classes);
});

test('photo bushes fill crown cells away from the trees (REQ-045)', () => {
  const s = 21;
  const classes = new Uint8Array(s * s).fill(GROUND.tree);
  const trees: Array<[number, number]> = [[0, 0]];
  const bushes = placeBushes(classes, s, trees, 2.5, 3.5);
  assert.ok(bushes.length > 10);
  for (const [x, z] of bushes) assert.ok(x * x + z * z >= 3.5 * 3.5);
  for (const [i, a] of bushes.entries()) {
    for (const b of bushes.slice(i + 1)) assert.ok((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 >= 2.5 * 2.5);
  }
  assert.equal(placeBushes(new Uint8Array(s * s).fill(GROUND.grass), s, []).length, 0);
});
