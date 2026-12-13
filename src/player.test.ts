import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BLOCK_IDS } from './map/blocks.ts';
import { createWorld, setBlock, type VoxelWorld } from './map/model.ts';
import {
  BRICK_HEIGHT as H,
  PLATE_HEIGHT,
  PLATES_PER_BRICK as P,
} from './map/scale.ts';
import {
  createPlayer,
  EYE_HEIGHT,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  type PlayerInput,
  type PlayerState,
  DUPLO_STEP_PLATES,
  inLeaves,
  inWater,
  LEAVES_FACTOR,
  SNOW_FACTOR,
  WADE_FACTOR,
  liftOutOfBlocks,
  STEP_PLATES,
  stepPlayer,
  WALK_SPEED,
  jumpSpeed,
  RUN_SPEED,
} from './player.ts';

/** Ground plate layers (4 bricks); the walking surface is at 4.8. */
const GROUND = 4 * P;
const FLOOR = GROUND * PLATE_HEIGHT;
const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;

/** 24x24 studs, 14 bricks high, solid up to layer GROUND - 1. */
function flatWorld(): VoxelWorld {
  const world = createWorld(24, 24, 14 * P, GROUND);
  for (let x = -12; x < 12; x++) {
    for (let z = -12; z < 12; z++) {
      for (let y = 0; y < GROUND; y++) setBlock(world, x, y, z, BLOCK_IDS.dirt);
    }
  }
  return world;
}

/** Fill a wall of `layers` whole bricks on the surface across all z at x. */
function wallAt(world: VoxelWorld, x: number, layers: number): void {
  for (let z = -12; z < 12; z++) {
    for (let y = GROUND; y < GROUND + layers * P; y++) {
      setBlock(world, x, y, z, BLOCK_IDS.wall);
    }
  }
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

function jumpPeak(world: VoxelWorld, state: PlayerState): number {
  let s = stepPlayer(world, state, { ...idle, jump: true }, 1 / 60);
  let top = s.y;
  for (let i = 0; i < 120; i++) {
    s = stepPlayer(world, s, idle, 1 / 60);
    top = Math.max(top, s.y);
  }
  return top;
}

const spawn = (world: VoxelWorld): PlayerState =>
  run(world, createPlayer(1, FLOOR, 1), idle, 0.2);

test('the body has toy-figure dimensions (REQ-027)', () => {
  assert.ok(near(PLAYER_HEIGHT, 4 * H));
  assert.ok(near(EYE_HEIGHT, 3.5 * H));
  assert.equal(PLAYER_RADIUS * 2, 1.5);
});

test('a standing player stays on the brick surface', () => {
  const world = flatWorld();
  const s = run(world, spawn(world), idle, 1);
  assert.ok(near(s.y, FLOOR), `y=${s.y}`);
  assert.equal(s.onGround, true);
});

test('a player falls into a dug 2x2 hole and lands one brick lower', () => {
  const world = flatWorld();
  const start = spawn(world);
  for (const [x, z] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ] as const) {
    for (let y = GROUND - P; y < GROUND; y++) {
      setBlock(world, x, y, z, BLOCK_IDS.air);
    }
  }
  const s = run(world, start, idle, 1);
  assert.ok(near(s.y, FLOOR - H), `y=${s.y}`);
  assert.equal(s.onGround, true);
});

test('a jump clears one brick but not two', () => {
  const world = flatWorld();
  const top = jumpPeak(world, spawn(world)) - FLOOR;
  assert.ok(top > H, `jump peak ${top}`);
  assert.ok(top < 2 * H, `jump peak ${top}`);
});

test('a running jump reaches a two-brick wall top but not three (REQ-081)', () => {
  const world = flatWorld();
  for (let x = 4; x < 12; x++) wallAt(world, x, 2);
  const sprint: PlayerInput = { vx: RUN_SPEED, vz: 0, jump: true };
  // Jump off a few studs before the wall, then keep running until landed.
  let up = run(world, spawn(world), { ...sprint, jump: false }, 0.05);
  up = run(world, up, sprint, 1 / 60);
  for (let i = 0; i < 120 && !(up.onGround && up.x > 4); i++) up = run(world, up, { ...sprint, jump: false }, 1 / 60);
  assert.ok(near(up.y, FLOOR + 2 * H), `y=${up.y} x=${up.x}`);
  // Walking it does not.
  const walked = run(world, spawn(world), { vx: WALK_SPEED, vz: 0, jump: true }, 1.5);
  assert.ok(walked.x < 4 - PLAYER_RADIUS + 0.01, `x=${walked.x}`);
  // Three bricks stop even a running jump.
  const high = flatWorld();
  wallAt(high, 4, 3);
  const blocked = run(high, spawn(high), sprint, 1.5);
  assert.ok(blocked.x < 4 - PLAYER_RADIUS + 0.01, `x=${blocked.x}`);
  assert.ok(jumpSpeed(RUN_SPEED, 0) > jumpSpeed(WALK_SPEED, 0));
});

test('jumping onto a one-brick ledge works, a two-brick wall blocks', () => {
  const world = flatWorld();
  for (let x = 4; x < 12; x++) wallAt(world, x, 1);
  const start = spawn(world);
  const east: PlayerInput = { vx: WALK_SPEED, vz: 0, jump: true };
  const onLedge = run(
    world,
    run(world, start, east, 0.5),
    { ...east, jump: false },
    1,
  );
  assert.ok(near(onLedge.y, FLOOR + H), `y=${onLedge.y}`);
  assert.ok(onLedge.x > 4);

  const blockedWorld = flatWorld();
  wallAt(blockedWorld, 4, 2);
  const blocked = run(blockedWorld, spawn(blockedWorld), east, 1.5);
  assert.ok(blocked.x < 4 - PLAYER_RADIUS + 0.01, `x=${blocked.x}`);
});

test('walls stop the player and diagonal movement slides along them', () => {
  const world = flatWorld();
  wallAt(world, 4, 5);
  const s = run(world, spawn(world), { vx: 6, vz: 6, jump: false }, 1);
  assert.ok(Math.abs(s.x - (4 - PLAYER_RADIUS)) < 0.01, `x=${s.x}`);
  assert.ok(s.z > 4, `slid to z=${s.z}`);
});

test('a ceiling stops an upward jump', () => {
  const world = flatWorld();
  // Ceiling layer directly above the head (body spans 4 layers).
  for (const x of [0, 1]) {
    for (const z of [0, 1]) {
      for (let y = GROUND + 4 * P; y < GROUND + 5 * P; y++) {
        setBlock(world, x, y, z, BLOCK_IDS.roof);
      }
    }
  }
  const top = jumpPeak(world, spawn(world));
  assert.ok(top < FLOOR + 0.01, `peak ${top}`);
});

test('the map edge is impassable and the bottom holds', () => {
  const world = createWorld(16, 16, 12 * P, 0);
  const s = run(world, createPlayer(0, 3, 0), { vx: 40, vz: -40, jump: false }, 2);
  assert.ok(s.x <= 8 - PLAYER_RADIUS, `x=${s.x}`);
  assert.ok(s.z >= -8 + PLAYER_RADIUS, `z=${s.z}`);
  assert.equal(s.y, 0);
});

test('walk velocity: keyboard diagonals are normalized, stick input scales', async () => {
  const { walkVelocity, WALK_SPEED } = await import('./player.ts');
  const fwd = walkVelocity(0, 1, 0);
  assert.ok(Math.abs(fwd.vz - WALK_SPEED) < 1e-9 && Math.abs(fwd.vx) < 1e-9);
  const diag = walkVelocity(1, 1, 0);
  assert.ok(Math.abs(Math.hypot(diag.vx, diag.vz) - WALK_SPEED) < 1e-9);
  const half = walkVelocity(0, 0.5, Math.PI / 2);
  assert.ok(Math.abs(half.vx - WALK_SPEED / 2) < 1e-9);
  assert.deepEqual(walkVelocity(0, 0, 1), { vx: 0, vz: 0 });
});

/** A raised area of `plates` plate layers on the surface for x >= x0. */
function stepAt(world: VoxelWorld, x0: number, plates: number): void {
  for (let x = x0; x < 12; x++) {
    for (let z = -12; z < 12; z++) {
      for (let y = GROUND; y < GROUND + plates; y++) {
        setBlock(world, x, y, z, BLOCK_IDS.grass);
      }
    }
  }
}

test('walking climbs steps of one to three plates without jumping', () => {
  assert.equal(STEP_PLATES, P);
  const east: PlayerInput = { vx: WALK_SPEED, vz: 0, jump: false };
  for (const plates of [1, 2, 3]) {
    const world = flatWorld();
    stepAt(world, 4, plates);
    const s = run(world, spawn(world), east, 1);
    assert.ok(s.x > 6, `plates=${plates} x=${s.x}`);
    assert.ok(near(s.y, FLOOR + plates * PLATE_HEIGHT), `plates=${plates} y=${s.y}`);
    assert.ok(s.onGround);
  }
});

test('a step higher than one brick still needs a jump', () => {
  const world = flatWorld();
  stepAt(world, 4, P + 1);
  const s = run(world, spawn(world), { vx: WALK_SPEED, vz: 0, jump: false }, 1);
  assert.ok(s.x < 4 - PLAYER_RADIUS + 0.01, `x=${s.x}`);
  assert.ok(near(s.y, FLOOR), `y=${s.y}`);
});

test('no step-up into a low ceiling', () => {
  const world = flatWorld();
  stepAt(world, 4, 1);
  // A ceiling over the step leaves only the player's height above the floor.
  const ceiling = GROUND + Math.round(PLAYER_HEIGHT / PLATE_HEIGHT);
  for (let x = 4; x < 12; x++) {
    for (let z = -12; z < 12; z++) setBlock(world, x, ceiling, z, BLOCK_IDS.wall);
  }
  const s = run(world, spawn(world), { vx: WALK_SPEED, vz: 0, jump: false }, 1);
  assert.ok(s.x < 4 - PLAYER_RADIUS + 0.01, `x=${s.x}`);
});

test('walking down a plate step just drops onto it', () => {
  const world = flatWorld();
  stepAt(world, -12, 1); // raised everywhere ...
  for (let x = 4; x < 12; x++) {
    for (let z = -12; z < 12; z++) setBlock(world, x, GROUND, z, BLOCK_IDS.air);
  }
  const start = run(world, createPlayer(1, FLOOR + PLATE_HEIGHT, 1), idle, 0.2);
  const s = run(world, start, { vx: WALK_SPEED, vz: 0, jump: false }, 1);
  assert.ok(s.x > 6, `x=${s.x}`);
  assert.ok(near(s.y, FLOOR), `y=${s.y}`);
});

test('surroundings outside the grid carry the player and steps of one Duplo brick are climbed (REQ-038)', () => {
  const world = flatWorld();
  const east: PlayerInput = { vx: WALK_SPEED, vz: 0, jump: false };
  // East of the grid: ground level, then one Duplo brick (six plates) up
  // from x = 16, then a two-Duplo wall from x = 24.
  world.outside = (x) => (x >= 24 ? GROUND + 3 * DUPLO_STEP_PLATES : x >= 16 ? GROUND + DUPLO_STEP_PLATES : GROUND);
  const s = run(world, createPlayer(9, FLOOR, 1), east, 2.5);
  assert.ok(s.x > 17 && s.x < 24, `x=${s.x}`);
  assert.ok(near(s.y, FLOOR + DUPLO_STEP_PLATES * PLATE_HEIGHT), `y=${s.y}`);
  assert.ok(s.onGround);
  // Inside the grid steps stay limited to one brick.
  const inner = flatWorld();
  stepAt(inner, 4, DUPLO_STEP_PLATES);
  const t = run(inner, spawn(inner), east, 1);
  assert.ok(t.x < 4, `x=${t.x}`);
  // Where nothing is loaded the surroundings block like the map edge.
  const unloaded = flatWorld();
  unloaded.outside = () => null;
  assert.ok(run(unloaded, createPlayer(9, FLOOR, 1), east, 1).x < 12);
});

test('the player walks into water one brick deep, wades slower, and climbs out (REQ-039)', () => {
  const world = flatWorld();
  // A pond across all z from x = 3 to 6: the top brick of ground is water.
  for (let x = 3; x < 7; x++) {
    for (let z = -12; z < 12; z++) {
      for (let y = GROUND - P; y < GROUND; y++) setBlock(world, x, y, z, BLOCK_IDS.water);
    }
  }
  const east: PlayerInput = { vx: WALK_SPEED, vz: 0, jump: false };
  let s = run(world, createPlayer(1, FLOOR, 1), east, 0.25);
  s = run(world, { ...s, x: 5 }, idle, 0.5);
  assert.ok(near(s.y, FLOOR - H), `stands on the pond floor, y=${s.y}`);
  assert.ok(inWater(world, s));
  const before = s.x;
  const wading = stepPlayer(world, s, east, 0.1);
  assert.ok(Math.abs(wading.x - before - WALK_SPEED * 0.1 * 0.5) < 1e-6, 'half speed');
  const out = run(world, s, east, 2);
  assert.ok(out.x > 8 && near(out.y, FLOOR), `climbed out, x=${out.x} y=${out.y}`);
  assert.ok(!inWater(world, out));
});

test('the player walks through bushes and crowns but not trunks (REQ-048)', () => {
  const world = flatWorld();
  // A hedge one brick high and a crown at head height across all z.
  for (let z = -12; z < 12; z++) {
    for (let y = GROUND; y < GROUND + P; y++) setBlock(world, 4, y, z, BLOCK_IDS.leaves);
    for (let y = GROUND + 3 * P; y < GROUND + 6 * P; y++) setBlock(world, 8, y, z, BLOCK_IDS.leaves);
  }
  const east: PlayerInput = { vx: WALK_SPEED, vz: 0, jump: false };
  const s = run(world, createPlayer(1, FLOOR, 1), east, 2.5);
  assert.ok(s.x > 10 && near(s.y, FLOOR), `passed through, x=${s.x} y=${s.y}`);
  // A trunk stops the player.
  for (let z = -12; z < 12; z++) {
    for (let y = GROUND; y < GROUND + 6 * P; y++) setBlock(world, 12, y, z, BLOCK_IDS.wood);
  }
  assert.ok(run(world, createPlayer(1, FLOOR, 1), east, 4).x < 12);
});

test('leaves slow the player down (REQ-048)', () => {
  const world = flatWorld();
  for (let z = -12; z < 12; z++) {
    for (let y = GROUND; y < GROUND + 2 * P; y++) setBlock(world, 5, y, z, BLOCK_IDS.leaves);
  }
  const east: PlayerInput = { vx: WALK_SPEED, vz: 0, jump: false };
  const inside = createPlayer(5.5, FLOOR, 1);
  assert.ok(inLeaves(world, inside));
  const moved = stepPlayer(world, inside, east, 0.1);
  assert.ok(Math.abs(moved.x - 5.5 - WALK_SPEED * 0.1 * LEAVES_FACTOR) < 1e-6, 'slowed');
  const out = createPlayer(9.5, FLOOR, 1);
  assert.ok(!inLeaves(world, out));
  assert.ok(Math.abs(stepPlayer(world, out, east, 0.1).x - 9.5 - WALK_SPEED * 0.1) < 1e-6, 'full speed');
});

test('a player inside bricks that appear where it stands is lifted on top (REQ-071)', () => {
  const world = flatWorld();
  const p = createPlayer(0.5, FLOOR, 0.5);
  assert.equal(liftOutOfBlocks(world, p), p, 'free feet stay');
  for (let y = GROUND; y < GROUND + 3; y++) setBlock(world, 0, y, 0, BLOCK_IDS.wall);
  const lifted = liftOutOfBlocks(world, p);
  assert.ok(near(lifted.y, FLOOR + 3 * PLATE_HEIGHT), `${lifted.y}`);
  // Bricks only under the edge of the body counts too.
  const q = createPlayer(1.5, FLOOR, 1.5);
  assert.ok(near(liftOutOfBlocks(world, q).y, FLOOR + 3 * PLATE_HEIGHT));
  // Standing right beside a wall does not lift.
  for (let y = GROUND; y < GROUND + 9; y++) setBlock(world, 5, y, 5, BLOCK_IDS.wall);
  const w = createPlayer(5 - PLAYER_RADIUS, FLOOR, 5.5);
  assert.equal(liftOutOfBlocks(world, w), w);
  // And it can walk on from there.
  const next = stepPlayer(world, lifted, { vx: 0, vz: 0, jump: false }, 1 / 60);
  assert.ok(next.y >= lifted.y - 1e-6);
});

test('snow plates are walked through, slower than wading (REQ-078)', () => {
  const world = flatWorld();
  for (let x = -12; x < 12; x++) {
    for (let z = -12; z < 12; z++) for (let y = GROUND; y < GROUND + 3; y++) setBlock(world, x, y, z, BLOCK_IDS.snow);
  }
  assert.ok(SNOW_FACTOR < WADE_FACTOR);
  let p = createPlayer(-8.5, FLOOR, 0.5);
  for (let i = 0; i < 60; i++) p = stepPlayer(world, p, { vx: WALK_SPEED, vz: 0, jump: false }, 1 / 60);
  // On the ground under the snow, moved at the snow speed.
  assert.ok(near(p.y, FLOOR), `${p.y}`);
  assert.ok(Math.abs(p.x - (-8.5 + WALK_SPEED * SNOW_FACTOR)) < 0.2, `${p.x}`);
});
