import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BLOCK_IDS } from './map/blocks.ts';
import { createWorld, getBlock, setBlock } from './map/model.ts';
import { PLATE_HEIGHT } from './map/scale.ts';
import { type Burst, launch, stepProjectile, THROW_COOLDOWN, stopsThrow, ThrowTimer, tileCell } from './throwing.ts';

function fly(world = createWorld(64, 64, 60, 1), targets: Array<{ id: number; x: number; y: number; z: number }> = [], forward = [0, 0, 1]): Burst {
  const p = launch([0, 20, 0], forward);
  for (let i = 0; i < 1000; i++) {
    const b = stepProjectile(p, 1 / 60, world, targets);
    if (b) return b;
  }
  throw new Error('still flying');
}

test('a throw arcs down and bursts on a wall (REQ-062)', () => {
  const world = createWorld(64, 64, 60, 1);
  for (let x = -5; x <= 5; x++) for (let y = 0; y < 60; y++) setBlock(world, x, y, 12, BLOCK_IDS.wall);
  const b = fly(world);
  assert.equal(b.kind, 'block');
  assert.ok(Math.abs(b.z - 12) < 0.5, `z ${b.z}`);
});

test('a throw hits a teddy in its path and nobody behind a wall (REQ-062)', () => {
  const teddy = { id: 7, x: 0, y: 20 - 3, z: 10 };
  const b = fly(undefined, [teddy]);
  assert.equal(b.kind, 'player');
  assert.ok(b.kind === 'player' && b.id === 7);
  const world = createWorld(64, 64, 60, 1);
  for (let x = -5; x <= 5; x++) for (let y = 0; y < 60; y++) setBlock(world, x, y, 5, BLOCK_IDS.wall);
  assert.equal(fly(world, [teddy]).kind, 'block');
});

test('water does not stop a throw', () => {
  const world = createWorld(64, 64, 60, 1);
  for (let x = -5; x <= 5; x++) for (let y = 0; y < 60; y++) setBlock(world, x, y, 5, BLOCK_IDS.water);
  // Ground far below catches it eventually.
  for (let x = -32; x < 32; x++) for (let z = -32; z < 32; z++) setBlock(world, x, 0, z, BLOCK_IDS.grass);
  const b = fly(world, [], [0, -0.7, 1]);
  assert.equal(b.kind, 'block');
  assert.ok(b.z > 6 && b.y < 2 * PLATE_HEIGHT);
});

test('bushes and tree crowns stop a throw; it stays on top or falls beside (REQ-073)', () => {
  const world = createWorld(64, 64, 80, 1);
  for (let x = -32; x < 32; x++) for (let z = -32; z < 32; z++) setBlock(world, x, 0, z, BLOCK_IDS.grass);
  // A high hedge of leaves 5 to 7 studs ahead, 59 plates high.
  for (let x = -5; x <= 5; x++) for (let z = 5; z <= 7; z++) for (let y = 1; y <= 59; y++) setBlock(world, x, y, z, BLOCK_IDS.leaves);
  const b = fly(world, [], [0, -0.7, 1]);
  assert.equal(b.kind, 'block');
  assert.ok(Math.abs(b.z - 5) < 0.5, `burst at the bush, z ${b.z}`);
  // From the side: the tile falls in front of the bush onto the grass.
  const side = tileCell(world, b.kind === 'block' ? b.air : [], 'summer')!;
  assert.equal(side[1], 1);
  assert.ok(side[2] < 5);
  // From above: it stays on top of the bush.
  assert.deepEqual(tileCell(world, [0.5, 60.3 * PLATE_HEIGHT, 6.5], 'winter'), [0, 60, 6]);
});

test('throws wait for the pause', () => {
  const t = new ThrowTimer();
  assert.ok(t.tryThrow());
  assert.ok(!t.tryThrow());
  t.update(THROW_COOLDOWN + 0.01);
  assert.ok(t.tryThrow());
});

test('the tile of a burst lies on the ground, also below a wall hit (REQ-066)', () => {
  const world = createWorld(64, 64, 60, 1);
  for (let x = -32; x < 32; x++) for (let z = -32; z < 32; z++) setBlock(world, x, 0, z, BLOCK_IDS.paved);
  for (let x = -5; x <= 5; x++) for (let y = 1; y < 12; y++) setBlock(world, x, y, 8, BLOCK_IDS.wall);
  // A ground hit: the tile right on the paving.
  assert.deepEqual(tileCell(world, [3.5, 1.2 * PLATE_HEIGHT, 2.5]), [3, 1, 2]);
  // A wall hit at 8 plates high: falls to the foot of the wall.
  assert.deepEqual(tileCell(world, [0.5, 8.5 * PLATE_HEIGHT, 7.9]), [0, 1, 7]);
  // However high the wall hit: it falls to the ground.
  assert.deepEqual(tileCell(world, [0.5, 40 * PLATE_HEIGHT, 7.9]), [0, 1, 7]);
  // A whole throw against the wall ends with its air point in front of it.
  const b = fly(world, [], [0, -1.6, 1]);
  assert.equal(b.kind, 'block');
  assert.ok(b.kind === 'block' && tileCell(world, b.air) !== null);
});

function paved(): ReturnType<typeof createWorld> {
  const world = createWorld(32, 32, 60, 1);
  for (let x = -16; x < 16; x++) for (let z = -16; z < 16; z++) setBlock(world, x, 0, z, BLOCK_IDS.paved);
  return world;
}

test('water bombs on the same spot spread into a one-tile puddle (REQ-066)', () => {
  const world = paved();
  const cells = new Set<string>();
  for (let i = 0; i < 9; i++) {
    const c = tileCell(world, [0.5, 6 * PLATE_HEIGHT, 0.5], 'summer');
    assert.ok(c, `throw ${i}`);
    assert.equal(c[1], 1, 'stays one tile thick');
    setBlock(world, c[0], c[1], c[2], BLOCK_IDS.water);
    cells.add(`${c[0]},${c[2]}`);
  }
  assert.equal(cells.size, 9);
  // A throw that flew into the puddle (water does not stop it) spreads too.
  const inside = tileCell(world, [0.5, 1.5 * PLATE_HEIGHT, 0.5], 'summer');
  assert.ok(inside && inside[1] === 1 && !cells.has(`${inside[0]},${inside[2]}`));
  // Nearest first: everything within two studs of the spot.
  for (const k of cells) {
    const [x, z] = k.split(',').map(Number);
    assert.ok(Math.abs(x!) + Math.abs(z!) <= 2, k);
  }
});

test('snowballs on the same spot pile up with steps of at most two plates (REQ-066)', () => {
  const world = paved();
  const top = (x: number, z: number) => {
    let y = 1;
    while (getBlock(world, x, y, z) !== 0) y++;
    return y;
  };
  for (let i = 0; i < 40; i++) {
    const c = tileCell(world, [0.5, 20 * PLATE_HEIGHT, 0.5], 'winter');
    assert.ok(c);
    setBlock(world, c[0], c[1], c[2], BLOCK_IDS.snowtile);
  }
  assert.ok(top(0, 0) > 3, `pile ${top(0, 0)}`);
  for (let x = -6; x <= 6; x++) {
    for (let z = -6; z <= 6; z++) {
      assert.ok(top(x, z) - top(x + 1, z) <= 2 && top(x + 1, z) - top(x, z) <= 2, `step at ${x},${z}`);
      assert.ok(top(x, z) - top(x, z + 1) <= 2 && top(x, z + 1) - top(x, z) <= 2, `step at ${x},${z}`);
    }
  }
});

test('a hit on a teddy leaves its tile on the ground at its feet (REQ-066)', () => {
  const world = paved();
  const teddy = { id: 3, x: 0.5, y: PLATE_HEIGHT, z: 10.5 };
  const p = launch([0.5, 4, 0.5], [0, 0, 1]);
  let b: Burst | null = null;
  for (let i = 0; i < 600 && !b; i++) b = stepProjectile(p, 1 / 60, world, [teddy]);
  assert.ok(b && b.kind === 'player');
  const c = tileCell(world, [b.x, b.y, b.z], 'summer');
  assert.ok(c && c[1] === 1 && Math.abs(c[2] - 10) <= 2, JSON.stringify(c));
});

test('snow plates stop throws though players walk through them (REQ-078)', () => {
  assert.ok(stopsThrow(BLOCK_IDS.snow));
  assert.ok(stopsThrow(BLOCK_IDS.leaves));
  assert.ok(!stopsThrow(BLOCK_IDS.water));
});
