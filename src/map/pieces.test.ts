import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ATLAS_TILES, buildChunkGeometry } from '../render/chunkMesh.ts';
import { BLOCK_IDS } from './blocks.ts';
import { createWorld, getBlock, setBlock } from './model.ts';
import {
  packShape,
  pieceAt,
  removePiece,
  samePiece,
  stampPiece,
  unpackShape,
} from './pieces.ts';

const P = 3;

test('piece footprints pack into 16 bits and back (REQ-029, REQ-040)', () => {
  for (const [w, d, duplo] of [
    [1, 1, false],
    [2, 4, false],
    [4, 2, false],
    [1, 3, false],
    [4, 4, true],
    [8, 4, true],
    [4, 8, true],
  ] as const) {
    for (let dx = 0; dx < w; dx++) {
      for (let dz = 0; dz < d; dz++) {
        const shape = packShape(w, d, dx, dz, duplo);
        assert.ok(shape >= 0 && shape < 65536);
        assert.deepEqual(unpackShape(shape), { w, d, dx, dz, duplo });
      }
    }
  }
  assert.deepEqual(unpackShape(0), { w: 1, d: 1, dx: 0, dz: 0, duplo: false });
});

test('breaking one stud of a 2x4 plate removes the whole plate', () => {
  const world = createWorld(16, 16, 6, 0);
  for (let x = 0; x < 3; x++) {
    for (let z = 0; z < 4; z++) setBlock(world, x, 2, z, BLOCK_IDS.street);
  }
  stampPiece(world, { id: BLOCK_IDS.street, x: 0, y: 2, z: 0, w: 2, h: 1, d: 4 });
  const p = pieceAt(world, 1, 2, 3, P);
  assert.deepEqual(p, { id: BLOCK_IDS.street, x: 0, y: 2, z: 0, w: 2, h: 1, d: 4 });
  assert.ok(samePiece(world, [0, 2, 0], [1, 2, 3], P));
  assert.ok(!samePiece(world, [1, 2, 0], [2, 2, 0], P));
  removePiece(world, 1, 2, 3, P);
  for (let x = 0; x < 2; x++) {
    for (let z = 0; z < 4; z++) {
      assert.equal(getBlock(world, x, 2, z), BLOCK_IDS.air);
    }
  }
  // The neighboring 1x1 plates stay.
  assert.equal(getBlock(world, 2, 2, 0), BLOCK_IDS.street);
});

test('a 1x2 brick spans three layers and breaks as one piece', () => {
  const world = createWorld(16, 16, 9, 0);
  for (let y = 3; y < 6; y++) {
    for (const z of [0, 1]) setBlock(world, 0, y, z, BLOCK_IDS.wall);
  }
  stampPiece(world, { id: BLOCK_IDS.wall, x: 0, y: 3, z: 0, w: 1, h: 3, d: 2 });
  assert.equal(pieceAt(world, 0, 4, 1, P)?.h, 3);
  removePiece(world, 0, 5, 0, P);
  for (let y = 3; y < 6; y++) {
    for (const z of [0, 1]) {
      assert.equal(getBlock(world, 0, y, z), BLOCK_IDS.air);
    }
  }
});

test('seams appear only at piece outlines', () => {
  const tops = (merged: boolean): Set<string> => {
    const world = createWorld(32, 32, 4, 0);
    setBlock(world, 0, 0, 0, BLOCK_IDS.paved);
    setBlock(world, 1, 0, 0, BLOCK_IDS.paved);
    if (merged) {
      stampPiece(world, { id: BLOCK_IDS.paved, x: 0, y: 0, z: 0, w: 2, h: 1, d: 1 });
    }
    const geo = buildChunkGeometry(world, 1, 1, { studs: false });
    // u coordinates within the tile, as fractions of a pixel row.
    return new Set(
      geo.uvs
        .filter((_, i) => i % 2 === 0)
        .map((u) => ((u * ATLAS_TILES) % 1).toFixed(4)),
    );
  };
  // Separate 1x1 pieces use only seam-edge coordinates; a merged 1x2 also
  // uses the seam-free inner coordinates where the two cells meet.
  assert.ok(!tops(false).has((1.5 / 16).toFixed(4)));
  assert.ok(tops(true).has((1.5 / 16).toFixed(4)));
});
