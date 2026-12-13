import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createPlayer, type PlayerState, stepPlayer, WALK_SPEED } from '../player.ts';
import { BLOCK_IDS } from './blocks.ts';
import { createWorld, getBlock, setBlock, type VoxelWorld } from './model.ts';
import { PLATE_HEIGHT, PLATES_PER_BRICK as P } from './scale.ts';
import { stampWaterTower, stepAngle, TOWER } from './waterTower.ts';

const BASE = 3 * P;
const DOOR = (-140 / 180) * Math.PI;
const START = DOOR + (25 / 180) * Math.PI;

function towerWorld(): VoxelWorld {
  const world = createWorld(64, 64, BASE + (TOWER.roof + 24) * P, BASE);
  for (let x = -32; x < 32; x++) {
    for (let z = -32; z < 32; z++) for (let y = 0; y < BASE; y++) setBlock(world, x, y, z, BLOCK_IDS.dirt);
  }
  stampWaterTower(world, 0, 0, BASE, DOOR);
  return world;
}

/** Walk straight to (x, z) at walking speed; false if stuck. */
function walkTo(world: VoxelWorld, p: PlayerState, x: number, z: number): PlayerState {
  for (let i = 0; i < 600; i++) {
    const dx = x - p.x;
    const dz = z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.25) return p;
    const v = Math.min(WALK_SPEED, d * 30) / d;
    p = stepPlayer(world, p, { vx: dx * v, vz: dz * v, jump: false }, 1 / 60);
  }
  assert.fail(`stuck at ${p.x.toFixed(2)} ${p.y.toFixed(2)} ${p.z.toFixed(2)} on the way to ${x} ${z}`);
}

/** A point in the middle of the stair sector of step n. */
function onStep(n: number, r = 4): [number, number] {
  const a = stepAngle(n, START);
  return [0.5 + r * Math.cos(a), 0.5 + r * Math.sin(a)];
}

test('the water tower is round, as tall as the real one, with a door (REQ-075)', () => {
  const world = towerWorld();
  const layers = (row: number) => BASE + row * P;
  // Shaft wall at 7 studs, tank at 14, nothing at 14 under the tank.
  assert.equal(getBlock(world, 7, layers(30), 0), BLOCK_IDS.wall);
  assert.equal(getBlock(world, 14, layers(30), 0), BLOCK_IDS.air);
  assert.notEqual(getBlock(world, 14, layers(85), 0), BLOCK_IDS.air);
  // Restaurant windows and the door in the south.
  let windows = 0;
  for (let x = -16; x <= 16; x++) {
    for (let z = -16; z <= 16; z++) if (getBlock(world, x, layers(TOWER.restaurant + 2), z) === BLOCK_IDS.window) windows++;
  }
  assert.ok(windows > 50, `${windows}`);
  assert.equal(getBlock(world, Math.round(7 * Math.cos(DOOR)), layers(1), Math.round(7 * Math.sin(DOOR))), BLOCK_IDS.air);
  // About 49 m to the roof's top (51 m with the antennas' base).
  const m = ((TOWER.roof + 1) * P * PLATE_HEIGHT * 0.3645) / 1;
  assert.ok(m > 47 && m < 51, `${m}`);
});

test('the spiral staircase leads up to the restaurant and the terrace (REQ-075)', () => {
  const world = towerWorld();
  // In through the door from the south.
  const at = (r: number): [number, number] => [0.5 + r * Math.cos(DOOR), 0.5 + r * Math.sin(DOOR)];
  let p = createPlayer(...[at(12)[0], BASE * PLATE_HEIGHT, at(12)[1]] as [number, number, number]);
  p = stepPlayer(world, p, { vx: 0, vz: 0, jump: false }, 1 / 60);
  p = walkTo(world, p, ...at(10));
  p = walkTo(world, p, ...at(3));
  // Up the steps, one sector after another.
  let restaurant: PlayerState | null = null;
  for (let n = 1; n <= TOWER.terrace; n++) {
    const [x, z] = onStep(n);
    p = walkTo(world, p, x, z);
    if (n === TOWER.restaurant) restaurant = p;
  }
  assert.ok(Math.abs(p.y - (BASE + TOWER.terrace * P) * PLATE_HEIGHT) < 1e-6, `${p.y}`);
  // Out onto the terrace and round it.
  const out = stepAngle(TOWER.terrace, START);
  p = walkTo(world, p, 0.5 + 12.8 * Math.cos(out), 0.5 + 12.8 * Math.sin(out));
  for (let i = 1; i <= 16; i++) {
    const a = out + (i / 16) * 2 * Math.PI;
    p = walkTo(world, p, 0.5 + 12.8 * Math.cos(a), 0.5 + 12.8 * Math.sin(a));
  }
  assert.ok(Math.abs(p.y - (BASE + TOWER.terrace * P) * PLATE_HEIGHT) < 1e-6, `${p.y}`);
  // The railing keeps the player on the terrace.
  for (let i = 0; i < 120; i++) p = stepPlayer(world, p, { vx: p.x * 2, vz: p.z * 2, jump: i % 20 === 0 }, 1 / 60);
  assert.ok(Math.hypot(p.x - 0.5, p.z - 0.5) < 15, 'behind the railing');
  // From the stairs into the restaurant and round it.
  assert.ok(restaurant);
  const into = stepAngle(TOWER.restaurant, START);
  let q = walkTo(world, restaurant, 0.5 + 10 * Math.cos(into), 0.5 + 10 * Math.sin(into));
  for (let i = 1; i <= 8; i++) {
    const a = into + (i / 8) * 2 * Math.PI;
    q = walkTo(world, q, 0.5 + 11 * Math.cos(a), 0.5 + 11 * Math.sin(a));
  }
  assert.ok(Math.abs(q.y - (BASE + TOWER.restaurant * P) * PLATE_HEIGHT) < 1e-6, `${q.y}`);
});
