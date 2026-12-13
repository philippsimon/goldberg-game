import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BLOCK_IDS } from '../map/blocks.ts';
import { ATLAS_TILES } from './chunkMesh.ts';
import { ATLAS_CELL, ATLAS_PAD } from './atlasPlugin.ts';
import { atlasPixels, padAtlas } from './textures.ts';

const SIZE = 16;
const px = (data: Uint8Array, id: number, x: number, y: number) => {
  const i = (y * SIZE * ATLAS_TILES + id * SIZE + x) * 4;
  return [data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!];
};

test('plain atlas tiles have no seam lines, see-through texels stay (anti-aliasing)', () => {
  const detailed = atlasPixels();
  const plain = atlasPixels(true);
  const wall = BLOCK_IDS.wall;
  // Detailed tiles darken their border (the seam); plain ones do not.
  assert.notDeepEqual(px(detailed, wall, 0, 0), px(detailed, wall, 8, 8));
  assert.deepEqual(px(plain, wall, 0, 0), px(plain, wall, 8, 8));
  assert.deepEqual(px(plain, wall, 3, 11), px(plain, wall, 8, 8));
  // The lattice fence keeps its holes.
  const fence = BLOCK_IDS.fence;
  let holes = 0;
  for (let y = 1; y < SIZE - 1; y++) for (let x = 1; x < SIZE - 1; x++) if (px(plain, fence, x, y)[3] === 0) holes++;
  assert.ok(holes > 50, `${holes} holes`);
  // Glass bricks (REQ-076): an opaque frame, a clear middle.
  const glass = BLOCK_IDS.glass;
  for (const data of [detailed, plain]) {
    assert.equal(px(data, glass, 0, 5)[3], 255);
    assert.equal(px(data, glass, 12, 12)[3], 0);
  }
});

test('padded atlas cells repeat their own tile edges, so mipmaps never mix tiles (REQ-031)', () => {
  const data = atlasPixels();
  const padded = padAtlas(data);
  const w = ATLAS_CELL * ATLAS_TILES;
  const cell = (id: number, x: number, y: number) => {
    const i = (y * w + id * ATLAS_CELL + x) * 4;
    return [padded[i]!, padded[i + 1]!, padded[i + 2]!, padded[i + 3]!];
  };
  const wall = BLOCK_IDS.wall;
  assert.deepEqual(cell(wall, ATLAS_PAD + 5, ATLAS_PAD + 7), px(data, wall, 5, 7));
  assert.deepEqual(cell(wall, 0, 0), px(data, wall, 0, 0));
  assert.deepEqual(cell(wall, ATLAS_CELL - 1, ATLAS_PAD + 3), px(data, wall, SIZE - 1, 3));
});
