import assert from 'node:assert/strict';
import { test } from 'node:test';

import { StreetNames } from './streets.ts';

test('the street name shows on the street and not beside it (REQ-072)', () => {
  const names = new StreetNames([
    { name: 'Lindenweg', width: 6, line: [[-100, 0], [0, 0], [0, 100]] },
    { name: 'Pfad', width: 2, line: [[-50, -40], [-50, 40]] },
  ]);
  assert.equal(names.nameAt(-60, 2.5), 'Lindenweg');
  assert.equal(names.nameAt(1, 60), 'Lindenweg');
  // Off the street: beside it, past its end, far away.
  assert.equal(names.nameAt(-60, 3.5), null);
  assert.equal(names.nameAt(-104, 0), null);
  assert.equal(names.nameAt(500, 500), null);
  // Where two meet the nearer centre line wins.
  assert.equal(names.nameAt(-50, 0.5), 'Pfad');
  assert.equal(names.nameAt(-50, -20), 'Pfad');
  assert.equal(names.nameAt(-48, -20), null);
});
