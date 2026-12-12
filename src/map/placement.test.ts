import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createPlayer, pieceOverlapsPlayer } from '../player.ts';
import { BLOCK_IDS } from './blocks.ts';
import { createWorld, getBlock, setBlock, type VoxelWorld } from './model.ts';
import { pieceAt, removePiece } from './pieces.ts';
import { placePiece, planPlacement } from './placement.ts';
import { PLATE_HEIGHT } from './scale.ts';

const P = 3;
const GROUND = 6; // two bricks of dirt; surface at layer 6

function world(): VoxelWorld {
  const w = createWorld(32, 32, 30, GROUND);
  for (let x = -16; x < 16; x++) {
    for (let z = -16; z < 16; z++) {
      for (let y = 0; y < GROUND; y++) setBlock(w, x, y, z, BLOCK_IDS.dirt);
    }
  }
  return w;
}

const up = [0, 1, 0] as const;

test('a 2x4 plate placed on the ground lies on top and breaks whole', () => {
  const w = world();
  const piece = planPlacement(
    w,
    { x: 0, y: GROUND - 1, z: 0, normal: up },
    { id: BLOCK_IDS.street, w: 2, d: 4 },
    P,
  );
  assert.deepEqual(piece, {
    id: BLOCK_IDS.street,
    x: 0,
    y: GROUND,
    z: 0,
    w: 2,
    h: 1,
    d: 4,
  });
  placePiece(w, piece!);
  assert.deepEqual(pieceAt(w, 1, GROUND, 3, P), piece);
  removePiece(w, 0, GROUND, 0, P);
  assert.equal(getBlock(w, 1, GROUND, 3), BLOCK_IDS.air);
});

test('bricks need a whole-brick height; plates go anywhere', () => {
  const w = world();
  const plate = planPlacement(
    w,
    { x: 0, y: GROUND - 1, z: 0, normal: up },
    { id: BLOCK_IDS.grass, w: 1, d: 1 },
    P,
  )!;
  placePiece(w, plate);
  const onPlate = { x: 0, y: GROUND, z: 0, normal: up };
  assert.equal(
    planPlacement(w, onPlate, { id: BLOCK_IDS.wall, w: 1, d: 1 }, P),
    null,
  );
  assert.ok(planPlacement(w, onPlate, { id: BLOCK_IDS.grass, w: 1, d: 1 }, P));
  const brick = planPlacement(
    w,
    { x: 3, y: GROUND - 1, z: 0, normal: up },
    { id: BLOCK_IDS.wall, w: 1, d: 2 },
    P,
  )!;
  assert.equal(brick.y, GROUND);
  assert.equal(brick.h, 3);
  placePiece(w, brick);
  // Against the brick's side, at its middle layer: same brick row.
  const side = planPlacement(
    w,
    { x: 3, y: GROUND + 1, z: 0, normal: [1, 0, 0] },
    { id: BLOCK_IDS.wall, w: 2, d: 1 },
    P,
  )!;
  assert.deepEqual([side.x, side.y, side.z], [4, GROUND, 0]);
});

test('pieces extend away from the face they are placed on', () => {
  const w = world();
  for (let y = GROUND; y < GROUND + 3; y++) setBlock(w, 0, y, 0, BLOCK_IDS.wall);
  const west = planPlacement(
    w,
    { x: 0, y: GROUND, z: 0, normal: [-1, 0, 0] },
    { id: BLOCK_IDS.wall, w: 4, d: 1 },
    P,
  )!;
  assert.deepEqual([west.x, west.z], [-4, 0]);
  const south = planPlacement(
    w,
    { x: 0, y: GROUND, z: 0, normal: [0, 0, -1] },
    { id: BLOCK_IDS.wall, w: 1, d: 3 },
    P,
  )!;
  assert.deepEqual([south.x, south.z], [0, -3]);
});

test('occupied cells, the map edge, and the player block placement', () => {
  const w = world();
  setBlock(w, 1, GROUND, 2, BLOCK_IDS.wall);
  const hit = { x: 0, y: GROUND - 1, z: 0, normal: up };
  const plate = { id: BLOCK_IDS.street, w: 2, d: 4 };
  assert.equal(planPlacement(w, hit, plate, P), null);
  const edge = { x: 15, y: GROUND - 1, z: 0, normal: up };
  assert.equal(planPlacement(w, edge, plate, P), null);
  const player = createPlayer(8.5, GROUND * PLATE_HEIGHT, 8.5);
  const underFoot = { x: 8, y: GROUND - 1, z: 8, normal: up };
  assert.equal(
    planPlacement(w, underFoot, { id: BLOCK_IDS.grass, w: 1, d: 1 }, P, (p) =>
      pieceOverlapsPlayer(player, p),
    ),
    null,
  );
  const aside = { x: 12, y: GROUND - 1, z: 12, normal: up };
  assert.ok(
    planPlacement(w, aside, { id: BLOCK_IDS.grass, w: 1, d: 1 }, P, (p) =>
      pieceOverlapsPlayer(player, p),
    ),
  );
});
