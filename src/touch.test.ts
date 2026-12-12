import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lookFromDrag, stickVector } from './touch.ts';

const close = (a: number, b: number): void =>
  assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('stick: centre and dead zone do not move', () => {
  assert.deepEqual(stickVector(0, 0, 50), { mx: 0, mz: 0 });
  assert.deepEqual(stickVector(5, -3, 50), { mx: 0, mz: 0 });
});

test('stick: pushing up walks forward at full speed at the edge', () => {
  const v = stickVector(0, -50, 50);
  close(v.mx, 0);
  close(v.mz, 1);
  const right = stickVector(80, 0, 50); // beyond the edge is clamped
  close(right.mx, 1);
  close(right.mz, 0);
});

test('stick: half way gives part speed in the pushed direction', () => {
  const v = stickVector(-20, 20, 50);
  const speed = Math.hypot(v.mx, v.mz);
  assert.ok(speed > 0.2 && speed < 0.6, String(speed));
  assert.ok(v.mx < 0 && v.mz < 0); // left and backwards
  close(v.mx, v.mz);
});

test('drag right and down turns right and down', () => {
  const t = lookFromDrag(100, 50, 0.01);
  close(t.yaw, 1);
  close(t.pitch, 0.5);
});
