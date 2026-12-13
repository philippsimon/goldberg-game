import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BLOCK_IDS } from '../map/blocks.ts';
import { createWorld, setBlock } from '../map/model.ts';
import {
  affectedChunks,
  buildChunkGeometry as build,
  buildStudGeometry,
  chunkDistance,
  AO_LEVELS,
  faceShade,
  FACES,
  CHUNK_SIZE,
  type MeshOptions,
  STUD_SEGMENTS,
} from './chunkMesh.ts';

const faces = (g: { indices: number[] }): number => g.indices.length / 6;
const cubic: MeshOptions = { voxelHeight: 1, platesPerBrick: 1, studs: false };
const buildChunkGeometry = (
  w: Parameters<typeof build>[0],
  cx: number,
  cz: number,
) => build(w, cx, cz, cubic);

test('a lone block produces six faces', () => {
  const world = createWorld(32, 32, 8, 0);
  setBlock(world, 2, 3, 2, BLOCK_IDS.wall);
  const geo = buildChunkGeometry(world, 1, 1);
  assert.equal(faces(geo), 6);
  assert.equal(geo.positions.length, 6 * 4 * 3);
  assert.equal(geo.uvs.length, 6 * 4 * 2);
});

test('a flat slab shows only its top faces; digging reveals the hole', () => {
  const world = createWorld(16, 16, 8, 2);
  for (let x = -8; x < 8; x++) {
    for (let z = -8; z < 8; z++) {
      setBlock(world, x, 0, z, BLOCK_IDS.dirt);
      setBlock(world, x, 1, z, BLOCK_IDS.grass);
    }
  }
  assert.equal(faces(buildChunkGeometry(world, 0, 0)), CHUNK_SIZE * CHUNK_SIZE);
  setBlock(world, 0, 1, 0, BLOCK_IDS.air);
  // One top face removed; four grass sides and the dirt top revealed.
  assert.equal(
    faces(buildChunkGeometry(world, 0, 0)),
    CHUNK_SIZE * CHUNK_SIZE - 1 + 4 + 1,
  );
});

test('a change on a chunk border rebuilds both chunks', () => {
  const world = createWorld(32, 32, 8, 0);
  assert.deepEqual(affectedChunks(world, 5, 5), [{ cx: 1, cz: 1 }]);
  const border = affectedChunks(world, 0, 5)
    .map((c) => `${c.cx},${c.cz}`)
    .sort();
  assert.deepEqual(border, ['0,1', '1,1']);
  // Map edges add no out-of-range chunks.
  assert.deepEqual(affectedChunks(world, -16, -16), [{ cx: 0, cz: 0 }]);
});

test('brick voxels are 1.2 units high and exposed tops get one stud', () => {
  const world = createWorld(32, 32, 8, 0);
  setBlock(world, 2, 3, 2, BLOCK_IDS.wall);
  const geo = build(world, 1, 1, { voxelHeight: 1.2, platesPerBrick: 1, studs: true });
  const ys = geo.positions.filter((_, i) => i % 3 === 1);
  const studTop = 4 * 1.2 + 0.2125;
  assert.ok(Math.abs(Math.min(...ys) - 3 * 1.2) < 1e-9);
  assert.ok(Math.abs(Math.max(...ys) - studTop) < 1e-9);
  // Six faces, plus the stud's sides and top-cap fan.
  const studTris = STUD_SEGMENTS * 2 + (STUD_SEGMENTS - 2);
  assert.equal(geo.indices.length / 3, 6 * 2 + studTris);
  // A block on top hides the stud below.
  setBlock(world, 2, 4, 2, BLOCK_IDS.wall);
  assert.equal(
    build(world, 1, 1, { voxelHeight: 1.2, platesPerBrick: 1, studs: true })
      .indices.length /
      3,
    10 * 2 + studTris,
  );
});

test('a brick of three plate layers textures its sides as one piece', () => {
  const world = createWorld(32, 32, 9, 0);
  for (let y = 3; y < 6; y++) setBlock(world, 2, y, 2, BLOCK_IDS.wall);
  const geo = build(world, 1, 1, { studs: false });
  // 4 sides x 3 layers + top + bottom.
  assert.equal(faces(geo), 14);
  const ys = geo.positions.filter((_, i) => i % 3 === 1);
  assert.ok(Math.abs(Math.min(...ys) - 1.2) < 1e-9);
  assert.ok(Math.abs(Math.max(...ys) - 2.4) < 1e-9);
  // Side v coordinates cover thirds of the tile, not the whole tile 3x.
  const vs = new Set(
    geo.uvs.filter((_, i) => i % 2 === 1).map((v) => v.toFixed(3)),
  );
  assert.equal(vs.size, 4);
});

test('studs are built separately, one per exposed top', () => {
  const world = createWorld(32, 32, 9, 0);
  setBlock(world, 2, 0, 2, BLOCK_IDS.grass);
  setBlock(world, 3, 0, 2, BLOCK_IDS.grass);
  setBlock(world, 3, 1, 2, BLOCK_IDS.grass); // covers the stud below
  // Flat tiles (REQ-039) carry no studs.
  setBlock(world, 5, 0, 2, BLOCK_IDS.street);
  setBlock(world, 6, 0, 2, BLOCK_IDS.water);
  const studTris = STUD_SEGMENTS * 2 + (STUD_SEGMENTS - 2);
  assert.equal(buildStudGeometry(world, 1, 1).indices.length / 3, 2 * studTris);
  // Faces alone carry no studs by default.
  const faces = build(world, 1, 1, {});
  const ys = faces.positions.filter((_, i) => i % 3 === 1);
  assert.ok(Math.max(...ys) <= 2 * 0.4 + 1e-9);
});

test('chunk distance measures to the nearest chunk edge', () => {
  const world = createWorld(64, 64, 4, 0);
  // Chunk (2, 2) covers x, z in [0, 16).
  assert.equal(chunkDistance(world, 2, 2, 5, 5), 0);
  assert.equal(chunkDistance(world, 2, 2, -3, 5), 3);
  assert.equal(chunkDistance(world, 2, 2, 19, 20), 5);
  assert.equal(chunkDistance(world, 0, 0, 0, 0), Math.hypot(16, 16));
});

test('glass bricks hide only glass faces, so walls behind them show (REQ-076)', () => {
  const world = createWorld(32, 32, 8, 0);
  setBlock(world, 2, 3, 2, BLOCK_IDS.glass);
  setBlock(world, 3, 3, 2, BLOCK_IDS.glass);
  // Two glass bricks side by side: the faces between them are left out.
  assert.equal(faces(buildChunkGeometry(world, 1, 1)), 10);
  // A wall next to the glass keeps its face behind the glass (the glass
  // face against the wall goes).
  setBlock(world, 4, 3, 2, BLOCK_IDS.wall);
  assert.equal(faces(buildChunkGeometry(world, 1, 1)), 10 - 1 + 6);
});

test('corner shading darkens corners next to solid cells, also after edits (REQ-077)', () => {
  const world = createWorld(32, 32, 8, 0);
  for (let x = -4; x < 4; x++) for (let z = -4; z < 4; z++) setBlock(world, x, 0, z, BLOCK_IDS.grass);
  const top = FACES.findIndex((f) => f.normal[1] === 1);
  // Open ground: all corners bright.
  assert.deepEqual(faceShade(world, 0, 0, 0, top), [1, 1, 1, 1]);
  // A wall to the +x side darkens the two corners on that side.
  setBlock(world, 1, 1, 0, BLOCK_IDS.wall);
  const shade = faceShade(world, 0, 0, 0, top);
  assert.equal(shade.filter((b) => b < 1).length, 2);
  assert.ok(shade.every((b) => b === 1 || b === AO_LEVELS[1]));
  // Removing it again (as a player would) brightens them.
  setBlock(world, 1, 1, 0, BLOCK_IDS.air);
  assert.deepEqual(faceShade(world, 0, 0, 0, top), [1, 1, 1, 1]);
  // Glass does not shade; the mesh carries one colour per vertex.
  setBlock(world, 1, 1, 0, BLOCK_IDS.glass);
  assert.deepEqual(faceShade(world, 0, 0, 0, top), [1, 1, 1, 1]);
  const geo = build(world, 0, 0, { ...cubic, ao: true });
  assert.equal(geo.colors!.length / 4, geo.positions.length / 3);
});
