import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FAST_CAR } from './cars.ts';
import {
  GINGERBREAD_COUNT,
  groundAt,
  HITS_TO_BREAK,
  HOLD_SECONDS,
  Horde,
  LEAVE_ALONE_SECONDS,
  type MobEvent,
  type MobPlayer,
  MOB_ID_BASE,
  RESPAWN_SECONDS,
  SPAWN_MAX,
  SPAWN_MIN,
} from './gingerbread.ts';
import { BLOCK_IDS } from './map/blocks.ts';
import { createWorld, setBlock, type VoxelWorld } from './map/model.ts';
import { PLATE_HEIGHT } from './map/scale.ts';

const GROUND = 6;
const FLOOR = GROUND * PLATE_HEIGHT;

/** 192 x 192 studs of flat ground around the start point. */
function yard(): VoxelWorld {
  const world = createWorld(192, 192, 60, GROUND);
  for (let x = -96; x < 96; x++) {
    for (let z = -96; z < 96; z++) for (let y = 0; y < GROUND; y++) setBlock(world, x, y, z, BLOCK_IDS.dirt);
  }
  return world;
}

const home = { x: 0, y: FLOOR, z: 0 };

/** One gingerbread man standing at (x, z). */
function oneAt(world: VoxelWorld, x: number, z: number): Horde {
  const horde = new Horde(world, home, () => 0.5, 1);
  horde.load([{ id: MOB_ID_BASE, x, y: FLOOR, z, yaw: 0, speed: 0, alive: true, holding: false, hits: 0 }]);
  return horde;
}

function run(horde: Horde, seconds: number, players: MobPlayer[]): MobEvent[] {
  const events: MobEvent[] = [];
  for (let t = 0; t < seconds; t += 1 / 30) events.push(...horde.step(1 / 30, players));
  return events;
}

test('gingerbread men appear on open ground around the school yard (REQ-087)', () => {
  const world = yard();
  // A small building: no spawning on or in it.
  for (let x = 20; x < 96; x++) for (let z = -96; z < 96; z++) for (let y = GROUND; y < 30; y++) setBlock(world, x, y, z, BLOCK_IDS.wall);
  assert.equal(groundAt(world, 40, 0, FLOOR), null, 'not on a roof');
  assert.equal(groundAt(world, -40, 0, FLOOR), FLOOR);
  let n = 0;
  const horde = new Horde(world, home, () => ((n = (n * 7 + 3) % 17), n / 17));
  run(horde, 3, []);
  const mobs = horde.states().filter((m) => m.alive);
  assert.equal(mobs.length, GINGERBREAD_COUNT);
  for (const m of mobs) {
    const r = Math.hypot(m.x, m.z);
    assert.ok(r >= SPAWN_MIN - 1 && r <= SPAWN_MAX + 1, `ring ${r}`);
    assert.ok(m.x < 20, 'outside the building');
    assert.ok(Math.abs(m.y - FLOOR) < 1e-6);
  }
});

test('a gingerbread man walks to the nearest player and holds them for 5 s (REQ-087)', () => {
  const horde = oneAt(yard(), -30, 0);
  const near = { id: 1, x: -15, y: FLOOR, z: 0 };
  const far = { id: 2, x: 30, y: FLOOR, z: 0 };
  // 15 studs at the gingerbread pace: about 2 s.
  const events = run(horde, 3, [near, far]);
  const hold = events.find((e) => e.kind === 'hold');
  assert.deepEqual(hold, { kind: 'hold', mob: MOB_ID_BASE, player: 1, seconds: HOLD_SECONDS });
  const m = horde.states()[0]!;
  assert.ok(m.holding);
  // While holding it stays; afterwards it goes on to the next player.
  run(horde, HOLD_SECONDS - 2, [near, far]);
  assert.ok(Math.hypot(horde.states()[0]!.x - near.x, horde.states()[0]!.z) < 3);
  const next = run(horde, 10, [near, far]);
  assert.deepEqual(
    next.filter((e) => e.kind === 'hold').map((e) => e.kind === 'hold' && e.player),
    [2],
    'the next player, not the same one again',
  );
});

test('a held player is left alone for a while, then chased again (REQ-087)', () => {
  const horde = oneAt(yard(), -5, 0);
  const only = { id: 1, x: 0, y: FLOOR, z: 0 };
  const first = run(horde, 3, [only]).filter((e) => e.kind === 'hold');
  assert.equal(first.length, 1);
  const during = run(horde, HOLD_SECONDS + LEAVE_ALONE_SECONDS - 4, [only]).filter((e) => e.kind === 'hold');
  assert.equal(during.length, 0, 'no second grab right after being let go');
  const later = run(horde, 8, [only]).filter((e) => e.kind === 'hold');
  assert.equal(later.length, 1);
});

test('five hits break a gingerbread man; a new one comes later (REQ-087)', () => {
  const horde = oneAt(yard(), -40, 0);
  for (let i = 1; i < HITS_TO_BREAK; i++) assert.equal(horde.hit(MOB_ID_BASE), null);
  const broken = horde.hit(MOB_ID_BASE);
  assert.equal(broken?.kind, 'broken');
  assert.equal(horde.targets().length, 0, 'no longer a target');
  assert.equal(horde.hit(MOB_ID_BASE), null);
  run(horde, RESPAWN_SECONDS - 1, []);
  assert.equal(horde.states()[0]!.alive, false);
  run(horde, 2, []);
  assert.equal(horde.states()[0]!.alive, true);
  assert.equal(horde.states()[0]!.hits, 0);
});

test('gingerbread men get over a one-brick step and round a wall (REQ-087)', () => {
  const world = yard();
  // A wall three bricks high from z = -6 to 6 at x = -10, a brick at -20.
  for (let z = -6; z <= 6; z++) for (let y = GROUND; y < GROUND + 9; y++) setBlock(world, -10, y, z, BLOCK_IDS.wall);
  for (let z = -3; z <= 3; z++) for (let y = GROUND; y < GROUND + 3; y++) setBlock(world, -20, y, z, BLOCK_IDS.wall);
  const horde = oneAt(world, -30, 0);
  const events = run(horde, 25, [{ id: 1, x: 0, y: FLOOR, z: 0 }]);
  assert.ok(events.some((e) => e.kind === 'hold'));
});

test('a fast car breaks a gingerbread man and is not stopped (REQ-096)', () => {
  const horde = oneAt(yard(), 0, 10);
  const car = (z: number, speed: number): MobPlayer => ({ id: 1, x: 0, y: FLOOR, z, car: { id: 2, yaw: 0, speed } });
  // Next to a fast car nobody is pulled out.
  const events = horde.step(1 / 30, [car(3, FAST_CAR)]);
  assert.deepEqual(events, []);
  const hit = horde.step(1 / 30, [car(6, FAST_CAR)]);
  assert.equal(hit.length, 1);
  assert.ok(hit[0]!.kind === 'broken' && hit[0]!.by === 1);
  assert.equal(horde.targets().length, 0);
});

test('a slow or standing car does not protect: the driver is pulled out (REQ-096)', () => {
  for (const speed of [0, 8, -8]) {
    const horde = oneAt(yard(), 0, 14);
    const events = run(horde, 6, [{ id: 1, x: 0, y: FLOOR, z: 0, car: { id: 2, yaw: 0, speed } }]);
    assert.deepEqual(events[0], { kind: 'hold', mob: MOB_ID_BASE, player: 1, seconds: HOLD_SECONDS });
    assert.equal(horde.targets().length, 1, 'and it is not broken');
  }
});

test('a tank shot breaks a gingerbread man at once (REQ-101)', () => {
  const horde = oneAt(yard(), -40, 0);
  assert.equal(horde.hit(MOB_ID_BASE, true)?.kind, 'broken');
});
