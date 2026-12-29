import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RateLimit } from './rateLimit.ts';

test('a burst passes, then only the steady rate (REQ-103)', () => {
  let now = 0;
  const limit = new RateLimit(10, 3, () => now);
  assert.deepEqual([1, 2, 3, 4].map(() => limit.allow()), [true, true, true, false]);
  now = 100;
  assert.deepEqual([limit.allow(), limit.allow()], [true, false]);
  now = 60_000;
  assert.deepEqual([1, 2, 3, 4].map(() => limit.allow()), [true, true, true, false], 'never more than the burst');
});
