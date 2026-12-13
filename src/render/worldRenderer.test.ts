import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildOrder } from './worldRenderer.ts';

test('near chunks ahead of a moving player are built first (REQ-082)', () => {
  const sq = (i: number, d: number) => ({ i, j: 0, key: `${i},0`, distance: d });
  // Chunks to the west (-x) and east (+x) of the player, east a bit farther.
  const list = [sq(-1, 8), sq(1, 9)];
  const centre = (s: { i: number }) => [s.i * 16, 0] as [number, number];
  assert.deepEqual(buildOrder(list, 0, 0, 0, 0, centre).map((s) => s.i), [-1, 1], 'standing: nearest first');
  assert.deepEqual(buildOrder(list, 0, 0, 25, 0, centre).map((s) => s.i), [1, -1], 'running east: east first');
});
