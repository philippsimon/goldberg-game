import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  advancePhase,
  MotionFilter,
  BEHIND_DISTANCE,
  behindCamera,
  nextCameraMode,
  TEDDY_HEIGHT,
  TEDDY_WIDTH,
  teddyPose,
} from './character.ts';
import { BLOCK_IDS } from './map/blocks.ts';
import { createWorld, setBlock } from './map/model.ts';
import { BRICK_HEIGHT } from './map/scale.ts';
import { PLAYER_HEIGHT, RUN_SPEED, WALK_SPEED } from './player.ts';

test('teddies have toy-figure size (REQ-056)', () => {
  assert.equal(TEDDY_HEIGHT, PLAYER_HEIGHT);
  assert.equal(TEDDY_HEIGHT, 4 * BRICK_HEIGHT);
  assert.equal(TEDDY_WIDTH, 2);
});

test('teddy poses: breathing, walking, running, jumping (REQ-056)', () => {
  const stand = teddyPose({ speed: 0, onGround: true, vy: 0 }, 0, 1);
  assert.equal(stand.legL, 0);
  assert.ok(Math.abs(stand.bob) <= 0.04);
  const walk = teddyPose({ speed: WALK_SPEED, onGround: true, vy: 0 }, Math.PI / 2, 0);
  assert.ok(walk.legL > 0 && walk.legR < 0, 'legs in opposition');
  assert.ok(walk.armL < 0 && walk.armR > 0, 'arms against the legs');
  const run = teddyPose({ speed: RUN_SPEED, onGround: true, vy: 0 }, Math.PI / 2, 0);
  assert.ok(run.legL > walk.legL, 'wider swing when running');
  const jump = teddyPose({ speed: 0, onGround: false, vy: 10 }, 0, 0);
  assert.ok(jump.armsUp > 0.5);
  // The phase moves with the distance walked, not with time alone.
  assert.equal(advancePhase(1, { speed: 0, onGround: true, vy: 0 }, 1), 1);
  assert.ok(advancePhase(0, { speed: WALK_SPEED, onGround: true, vy: 0 }, 0.1) > 0);
});

test('the camera behind keeps its distance and stops before a wall (REQ-057)', () => {
  const world = createWorld(64, 64, 40, 1);
  const eye: [number, number, number] = [0, 10, 0];
  const free = behindCamera(world, eye, [0, 0, 1]);
  assert.ok(Math.abs(free.distance - BEHIND_DISTANCE) < 1e-9);
  assert.ok(free.position[2] < -5 && free.position[1] > eye[1]);
  // A wall three studs behind the character.
  for (let x = -5; x <= 5; x++) for (let y = 0; y < 30; y++) setBlock(world, x, y, -3, BLOCK_IDS.wall);
  const near = behindCamera(world, eye, [0, 0, 1]);
  assert.ok(near.distance < 3, `${near.distance}`);
  assert.ok(near.position[2] > -2, 'in front of the wall');
  assert.equal(nextCameraMode('first'), 'behind');
  assert.equal(nextCameraMode('behind'), 'first');
});

test('leaves do not push the camera behind in (REQ-057, REQ-048)', () => {
  const world = createWorld(64, 64, 40, 1);
  for (let x = -5; x <= 5; x++) for (let y = 0; y < 30; y++) setBlock(world, x, y, -3, BLOCK_IDS.leaves);
  const view = behindCamera(world, [0, 10, 0], [0, 0, 1]);
  assert.ok(Math.abs(view.distance - BEHIND_DISTANCE) < 1e-9);
});

test('short hops over steps and speed jitter do not flap the arms (REQ-056)', () => {
  const f = new MotionFilter();
  const dt = 1 / 60;
  let up = 0;
  for (let i = 0; i < 120; i++) {
    // Walking with a one-frame lift every 10 frames and jittery speed.
    const m = f.update({ speed: WALK_SPEED * (i % 2 ? 1.4 : 0.6), onGround: i % 10 !== 0, vy: 0 }, dt);
    if (teddyPose(m, 1, 0).armsUp > 0) up++;
  }
  assert.equal(up, 0);
  // A real jump shows the arms up after a short time.
  let air = 0;
  for (let i = 0; i < 30; i++) air = f.update({ speed: 0, onGround: false, vy: 5 }, dt).onGround ? air : air + 1;
  assert.ok(air > 10);
});

test('arms and legs swing at a calm pace, even when running (REQ-056)', () => {
  let phase = 0;
  for (let i = 0; i < 60; i++) phase += advancePhase(0, { speed: RUN_SPEED, onGround: true, vy: 0 }, 1 / 60);
  // At most 2.2 cycles per second.
  assert.ok(phase / (Math.PI * 2) <= 2.2 + 1e-9, `${phase / (Math.PI * 2)} cycles`);
});
