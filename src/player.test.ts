import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BLOCK_IDS } from './map/blocks.ts';
import { createWorld, setBlock, type VoxelWorld } from './map/model.ts';
import {
  createPlayer,
  PLAYER_RADIUS,
  type PlayerInput,
  type PlayerState,
  stepPlayer,
} from './player.ts';

const GROUND = 4;

/** 16x16 world, 12 high, solid up to y = GROUND - 1. */
function flatWorld(): VoxelWorld {
  const world = createWorld(16, 16, 12, GROUND);
  for (let x = -8; x < 8; x++) {
    for (let z = -8; z < 8; z++) {
      for (let y = 0; y < GROUND; y++) setBlock(world, x, y, z, BLOCK_IDS.dirt);
    }
  }
  return world;
}

const idle: PlayerInput = { vx: 0, vz: 0, jump: false };

function run(
  world: VoxelWorld,
  state: PlayerState,
  input: PlayerInput,
  seconds: number,
): PlayerState {
  let s = state;
  for (let t = 0; t < seconds; t += 1 / 60) {
    s = stepPlayer(world, s, input, 1 / 60);
  }
  return s;
}

function maxHeight(world: VoxelWorld, state: PlayerState): number {
  let s = stepPlayer(world, state, { ...idle, jump: true }, 1 / 60);
  let top = s.y;
  for (let i = 0; i < 120; i++) {
    s = stepPlayer(world, s, idle, 1 / 60);
    top = Math.max(top, s.y);
  }
  return top;
}

test('a standing player stays on the ground', () => {
  const world = flatWorld();
  const s = run(world, createPlayer(0.5, GROUND, 0.5), idle, 1);
  assert.equal(s.y, GROUND);
  assert.equal(s.onGround, true);
});

test('a player falls into a dug hole and lands one block lower', () => {
  const world = flatWorld();
  const start = run(world, createPlayer(0.5, GROUND, 0.5), idle, 0.2);
  setBlock(world, 0, GROUND - 1, 0, BLOCK_IDS.air);
  const s = run(world, start, idle, 1);
  assert.equal(s.y, GROUND - 1);
  assert.equal(s.onGround, true);
});

test('a jump clears one block but not two', () => {
  const world = flatWorld();
  const grounded = run(world, createPlayer(0.5, GROUND, 0.5), idle, 0.2);
  const top = maxHeight(world, grounded);
  assert.ok(top > GROUND + 1, `jump peak ${top}`);
  assert.ok(top < GROUND + 2, `jump peak ${top}`);
});

test('jumping onto a one-block ledge works, a two-block wall blocks', () => {
  const world = flatWorld();
  for (let x = 2; x < 8; x++) {
    for (let z = -8; z < 8; z++) setBlock(world, x, GROUND, z, BLOCK_IDS.wall);
  }
  const start = run(world, createPlayer(0.5, GROUND, 0.5), idle, 0.2);
  const east: PlayerInput = { vx: 4.3, vz: 0, jump: true };
  const onLedge = run(
    world,
    run(world, start, east, 0.5),
    { ...east, jump: false },
    1,
  );
  assert.equal(onLedge.y, GROUND + 1);
  assert.ok(onLedge.x > 2);

  for (let z = -8; z < 8; z++) {
    setBlock(world, 2, GROUND + 1, z, BLOCK_IDS.wall);
  }
  const blocked = run(world, start, east, 1.5);
  assert.ok(blocked.x < 2 - PLAYER_RADIUS + 0.01, `x=${blocked.x}`);
});

test('walls stop the player and diagonal movement slides along them', () => {
  const world = flatWorld();
  for (let z = -8; z < 8; z++) {
    for (let y = GROUND; y < GROUND + 3; y++) {
      setBlock(world, 3, y, z, BLOCK_IDS.wall);
    }
  }
  const start = run(world, createPlayer(0.5, GROUND, 0.5), idle, 0.2);
  const s = run(world, start, { vx: 3, vz: 3, jump: false }, 1);
  assert.ok(Math.abs(s.x - (3 - PLAYER_RADIUS)) < 0.01, `x=${s.x}`);
  assert.ok(s.z > 3, `slid to z=${s.z}`);
});

test('a ceiling stops an upward jump', () => {
  const world = flatWorld();
  setBlock(world, 0, GROUND + 2, 0, BLOCK_IDS.roof);
  const start = run(world, createPlayer(0.5, GROUND, 0.5), idle, 0.2);
  const top = maxHeight(world, start);
  assert.ok(top < GROUND + 0.21, `peak ${top}`);
});

test('the map edge is impassable and the bottom holds', () => {
  const world = createWorld(16, 16, 12, 0);
  const s = run(world, createPlayer(0, 3, 0), { vx: 20, vz: -20, jump: false }, 2);
  assert.ok(s.x <= 8 - PLAYER_RADIUS, `x=${s.x}`);
  assert.ok(s.z >= -8 + PLAYER_RADIUS, `z=${s.z}`);
  assert.equal(s.y, 0);
});
