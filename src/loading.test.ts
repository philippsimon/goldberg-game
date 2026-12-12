import assert from 'node:assert/strict';
import { test } from 'node:test';

import { stepFraction } from './loading.ts';

test('loading bar fractions follow the tiles loaded (REQ-050)', () => {
  assert.equal(stepFraction(0.3, 0.8, 0, 10), 0.3);
  assert.equal(stepFraction(0.3, 0.8, 5, 10), 0.55);
  assert.equal(stepFraction(0.3, 0.8, 12, 10), 0.8);
  assert.equal(stepFraction(0.3, 0.8, 0, 0), 0.8);
});
