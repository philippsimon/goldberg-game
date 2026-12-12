import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildChunkGeometry } from '../render/chunkMesh.ts';
import { BLOCK_IDS, materialOf } from './blocks.ts';
import { createWorld, getBlock, setBlock, type VoxelWorld } from './model.ts';
import { pieceAt, removePiece, slopeFootprint, tilePieces } from './pieces.ts';
import { placePiece, planPlacement } from './placement.ts';
import { ridgeForm, slopeForm, slopeHeightAt, slopeId, slopeOf, slopeProfile } from './slopes.ts';

const P = 3;
const TILE = 0; // slope material index of roof tiles

function ground(): VoxelWorld {
  const w = createWorld(32, 32, 30, 6);
  for (let x = -16; x < 16; x++) {
    for (let z = -16; z < 16; z++) {
      for (let y = 0; y < 6; y++) setBlock(w, x, y, z, BLOCK_IDS.dirt);
    }
  }
  return w;
}

/** Fill a brick (three plates) with one id. */
function brick(w: VoxelWorld, x: number, y: number, z: number, id: number): void {
  for (let p = 0; p < P; p++) setBlock(w, x, y + p, z, id);
}

test('slope ids hold material, direction and form (REQ-041)', () => {
  const id = slopeId(TILE, 3, slopeForm(3, 1));
  assert.deepEqual(slopeOf(id), { material: TILE, dir: 3, form: 4 });
  assert.equal(materialOf(id), BLOCK_IDS.tile);
  assert.equal(slopeOf(BLOCK_IDS.tile), null);
  // A run of three falls a third of the brick per cell.
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
  near(slopeProfile(slopeForm(3, 0)).lo, 2 / 3);
  near(slopeProfile(slopeForm(3, 2)).hi, 1 / 3);
  assert.equal(slopeProfile(slopeForm(3, 2)).lo, 0);
  assert.equal(slopeHeightAt(slopeForm(1, 0), 0.5), 0.5);
  // A ridge peaks in the middle.
  assert.equal(slopeHeightAt(ridgeForm(1), 0.5), 1);
  assert.equal(slopeHeightAt(ridgeForm(1), 0), 0.5);
});

test('a lone slope brick is a wedge with a tilted top (REQ-041)', () => {
  const w = ground();
  const before = buildChunkGeometry(w, 1, 1).indices.length;
  brick(w, 2, 6, 2, slopeId(TILE, 0, slopeForm(1, 0)));
  const geo = buildChunkGeometry(w, 1, 1);
  // Back, two triangular sides and the slope; the bottom lies on dirt and
  // hides one dirt top.
  assert.equal((geo.indices.length - before) / 3, 2 + 1 + 1 + 2 - 2);
  // The slope faces up and downhill (+x).
  const tilted = [];
  for (let i = 0; i < geo.normals.length; i += 3) {
    const nx = geo.normals[i]!;
    const ny = geo.normals[i + 1]!;
    const nz = geo.normals[i + 2]!;
    if (ny > 0.1 && ny < 0.99) tilted.push([nx, ny, nz]);
  }
  assert.equal(tilted.length, 4);
  for (const [nx, , nz] of tilted as Array<[number, number, number]>) {
    assert.ok(nx > 0.5);
    assert.ok(Math.abs(nz) < 1e-9);
  }
  // The top reaches the brick's height at the back only.
  const ys = [];
  for (let i = 1; i < geo.positions.length; i += 3) ys.push(geo.positions[i]!);
  assert.ok(Math.abs(Math.max(...ys) - 9 * 0.4) < 1e-9);
});

test('a brick behind a slope keeps the face the slope does not cover (REQ-041)', () => {
  const w = ground();
  brick(w, 2, 6, 2, slopeId(TILE, 0, slopeForm(1, 0)));
  brick(w, 3, 6, 2, BLOCK_IDS.wall);
  const geo = buildChunkGeometry(w, 1, 1);
  // The wall brick's -x face is open above the slope: it is drawn.
  let facing = 0;
  for (let i = 0; i < geo.normals.length; i += 3) if (geo.normals[i] === -1) facing++;
  assert.ok(facing >= 4);
});

test('slope cells join into slope pieces along the eaves (REQ-041)', () => {
  const w = ground();
  // A 33° roof face falling towards -z, four studs long: two cells per run.
  for (let x = 0; x < 4; x++) {
    brick(w, x, 6, 1, slopeId(TILE, 3, slopeForm(2, 0)));
    brick(w, x, 6, 0, slopeId(TILE, 3, slopeForm(2, 1)));
  }
  tilePieces(w, () => 'large', P);
  const p = pieceAt(w, 2, 7, 1, P)!;
  assert.deepEqual([p.x, p.y, p.z, p.w, p.h, p.d], [0, 6, 0, 4, 3, 2]);
  // Footprints never span two cells of a 45° run.
  const one = slopeId(TILE, 0, slopeForm(1, 0));
  assert.deepEqual(slopeFootprint(one, () => true), [1, 4]);
});

test('slope bricks are placed falling one way and removed whole (REQ-041)', () => {
  const w = ground();
  const hit = { x: 0, y: 5, z: 0, normal: [0, 1, 0] as const };
  const choice = { id: BLOCK_IDS.tile, w: 1, d: 3, slope: { dir: 2 as const, ridge: false } };
  // The run is along z here: 1 x 3 is a 22° slope falling towards +z.
  const piece = planPlacement(w, hit, choice, P)!;
  assert.deepEqual([piece.x, piece.y, piece.z, piece.w, piece.d], [0, 6, 0, 1, 3]);
  placePiece(w, piece);
  assert.deepEqual(slopeOf(getBlock(w, 0, 7, 0)), { material: TILE, dir: 2, form: 3 });
  assert.deepEqual(slopeOf(getBlock(w, 0, 7, 2)), { material: TILE, dir: 2, form: 5 });
  // Grass is no slope material.
  assert.equal(planPlacement(w, hit, { ...choice, id: BLOCK_IDS.grass }, P), null);
  const removed = removePiece(w, 0, 8, 1, P)!;
  assert.deepEqual([removed.z, removed.d], [0, 3]);
  assert.equal(getBlock(w, 0, 7, 2), BLOCK_IDS.air);
});
