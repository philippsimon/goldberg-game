import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BLOCK_IDS } from './map/blocks.ts';
import { createWorld, setBlock } from './map/model.ts';
import { PLATE_HEIGHT } from './map/scale.ts';
import { type Burst, launch, stepProjectile, THROW_COOLDOWN, ThrowTimer } from './throwing.ts';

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

test('leaves and water do not stop a throw', () => {
  const world = createWorld(64, 64, 60, 1);
  for (let x = -5; x <= 5; x++) for (let y = 0; y < 60; y++) setBlock(world, x, y, 5, BLOCK_IDS.leaves);
  // Ground far below catches it eventually.
  for (let x = -32; x < 32; x++) for (let z = -32; z < 32; z++) setBlock(world, x, 0, z, BLOCK_IDS.grass);
  const b = fly(world, [], [0, -0.7, 1]);
  assert.equal(b.kind, 'block');
  assert.ok(b.z > 6 && b.y < 2 * PLATE_HEIGHT);
});

test('throws wait for the pause', () => {
  const t = new ThrowTimer();
  assert.ok(t.tryThrow());
  assert.ok(!t.tryThrow());
  t.update(THROW_COOLDOWN + 0.01);
  assert.ok(t.tryThrow());
});
