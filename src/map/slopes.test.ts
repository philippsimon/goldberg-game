import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildChunkGeometry } from '../render/chunkMesh.ts';
import { BLOCK_IDS, materialOf } from './blocks.ts';
import { createWorld, getBlock, setBlock, type VoxelWorld } from './model.ts';
import { fixSlopeCells, pieceAt, removePiece, slopePieceAt, tilePieces } from './pieces.ts';
import { placePiece, planPlacement } from './placement.ts';
import {
  RIDGE25_FORM,
  slopeForm,
  slopeHeightAt,
  slopeId,
  slopeOf,
  slopeProfile,
  TOP_FORM,
} from './slopes.ts';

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
  assert.deepEqual(slopeOf(id), { material: TILE, dir: 3, form: 5 });
  assert.equal(materialOf(id), BLOCK_IDS.tile);
  assert.equal(slopeOf(BLOCK_IDS.tile), null);
  // An 18° slope falls a third of the brick per cell.
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
  near(slopeProfile(slopeForm(3, 0)).lo, 2 / 3);
  near(slopeProfile(slopeForm(3, 2)).hi, 1 / 3);
  assert.equal(slopeProfile(slopeForm(3, 2)).lo, 0);
  assert.equal(slopeHeightAt(slopeForm(1, 0), 0.5), 0.5);
  // The stud row is a full brick; a 25° ridge half is two plates high.
  assert.deepEqual(slopeProfile(TOP_FORM), { hi: 1, lo: 1 });
  near(slopeProfile(RIDGE25_FORM).hi, 2 / 3);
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

test('slope cells join into real slope pieces only (REQ-042)', () => {
  const w = ground();
  // A 25° roof face falling towards -z, five studs long: stud row at z 2,
  // slope cells at z 1 and 0.
  for (let x = 0; x < 5; x++) {
    brick(w, x, 6, 2, slopeId(TILE, 3, TOP_FORM));
    brick(w, x, 6, 1, slopeId(TILE, 3, slopeForm(2, 0)));
    brick(w, x, 6, 0, slopeId(TILE, 3, slopeForm(2, 1)));
  }
  tilePieces(w, () => 'large', P);
  // Real widths are 1, 2, 3, 4 and 6: five studs become 4 + 1.
  const p = pieceAt(w, 2, 7, 1, P)!;
  assert.deepEqual([p.x, p.y, p.z, p.w, p.h, p.d], [0, 6, 0, 4, 3, 3]);
  const q = pieceAt(w, 4, 7, 0, P)!;
  assert.deepEqual([q.x, q.w, q.d], [4, 1, 3]);
  // A 45° slope piece is its stud row and one slope cell; a slope cell
  // alone is no piece.
  const top = slopeId(TILE, 0, TOP_FORM);
  const one = slopeId(TILE, 0, slopeForm(1, 0));
  for (let z = 4; z < 14; z++) {
    brick(w, 8, 9, z, top);
    brick(w, 9, 9, z, one);
  }
  brick(w, 12, 9, 4, one);
  // Ten studs long across: split on the 8-stud grid into 4 (z 4-7) and
  // 6 (z 8-13); every cell finds the same piece.
  assert.deepEqual(slopePieceAt(w, 9, 10, 5, P), { x: 8, z: 4, w: 2, d: 4 });
  assert.deepEqual(slopePieceAt(w, 8, 9, 13, P), { x: 8, z: 8, w: 2, d: 6 });
  assert.equal(slopePieceAt(w, 12, 9, 4, P), null);
  // Two 45° slope cells back to back are a ridge brick.
  const west = slopeId(TILE, 1, slopeForm(1, 0));
  brick(w, 0, 9, 8, west);
  brick(w, 1, 9, 8, one);
  assert.deepEqual(slopePieceAt(w, 1, 9, 8, P), { x: 0, z: 8, w: 2, d: 1 });
});

test('slope cells outside a real piece become plain bricks (REQ-042)', () => {
  const w = ground();
  const top = slopeId(TILE, 0, TOP_FORM);
  const one = slopeId(TILE, 0, slopeForm(1, 0));
  brick(w, 0, 6, 0, top);
  brick(w, 1, 6, 0, one);
  // A lone slope cell, and the stud row of a piece without its slope.
  brick(w, 5, 6, 5, one);
  brick(w, 7, 6, 7, top);
  fixSlopeCells(w, -16, -16, 15, 15, 0, 30, P);
  assert.equal(getBlock(w, 1, 7, 0), one);
  assert.equal(getBlock(w, 5, 7, 5), BLOCK_IDS.tile);
  assert.equal(getBlock(w, 7, 7, 7), top);
});

test('slope bricks are placed falling one way and removed whole (REQ-041)', () => {
  const w = ground();
  const hit = { x: 0, y: 5, z: 0, normal: [0, 1, 0] as const };
  const choice = { id: BLOCK_IDS.tile, w: 1, d: 4, slope: { dir: 2 as const, kind: 'slope18' as const } };
  // The fall line is along z here: a 1 x 4 18° slope falling towards +z.
  const piece = planPlacement(w, hit, choice, P)!;
  assert.deepEqual([piece.x, piece.y, piece.z, piece.w, piece.d], [0, 6, 0, 1, 4]);
  placePiece(w, piece);
  assert.deepEqual(slopeOf(getBlock(w, 0, 7, 0)), { material: TILE, dir: 2, form: TOP_FORM });
  assert.deepEqual(slopeOf(getBlock(w, 0, 7, 3)), { material: TILE, dir: 2, form: 6 });
  // Grass is no slope material, and sizes that do not exist are refused.
  assert.equal(planPlacement(w, hit, { ...choice, id: BLOCK_IDS.grass }, P), null);
  assert.equal(planPlacement(w, hit, { ...choice, w: 3 }, P), null);
  assert.equal(planPlacement(w, hit, { ...choice, d: 3 }, P), null);
  const removed = removePiece(w, 0, 8, 1, P)!;
  assert.deepEqual([removed.z, removed.d], [0, 4]);
  assert.equal(getBlock(w, 0, 7, 3), BLOCK_IDS.air);
  // A ridge brick: the cell at lower x falls to -x.
  const ridge = planPlacement(w, { x: 4, y: 5, z: 4, normal: [0, 1, 0] as const }, {
    id: BLOCK_IDS.tile, w: 2, d: 2, slope: { dir: 0 as const, kind: 'ridge45' as const },
  }, P)!;
  placePiece(w, ridge);
  assert.equal(slopeOf(getBlock(w, 4, 7, 4))!.dir, 1);
  assert.equal(slopeOf(getBlock(w, 5, 7, 4))!.dir, 0);
});
