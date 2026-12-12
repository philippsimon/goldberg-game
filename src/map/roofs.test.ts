import assert from 'node:assert/strict';
import { test } from 'node:test';

import { roofColumn, roofPlanes, roofTop } from './roofs.ts';
import { isRidge } from './slopes.ts';

const M = 0.3646;

test('a hip roof falls to all four sides; pitch picks the run (REQ-041)', () => {
  // 10 x 6 m hip roof, eaves at 0 m, ridge from (2, 3) to (8, 3) at 3 m.
  const planes = roofPlanes([
    [[0, 0, 0], [10, 0, 0], [8, 3, 3], [2, 3, 3]],
    [[10, 6, 0], [0, 6, 0], [2, 3, 3], [8, 3, 3]],
    [[0, 6, 0], [0, 0, 0], [2, 3, 3]],
    [[10, 0, 0], [10, 6, 0], [8, 3, 3]],
  ]);
  assert.equal(planes.length, 4);
  const at = (e: number, n: number) => roofColumn(planes, e, n, 0, M)!;
  assert.equal(at(5, 0.5).dir, 3); // south face falls to -z (south)
  assert.equal(at(5, 5.5).dir, 2);
  assert.equal(at(0.5, 3).dir, 1);
  assert.equal(at(9.5, 3).dir, 0);
  // 45° faces: one brick per 0.875 studs, so a run of one stud.
  assert.equal(at(5, 0.5).run, 1);
  // A shallow 15° shed roof: runs of three studs.
  const shed = roofPlanes([[[0, 0, 0], [6, 0, 0], [6, 6, 6 * Math.tan(0.26)], [0, 6, 6 * Math.tan(0.26)]]]);
  assert.equal(roofColumn(shed, 3, 3, 0, M)!.run, 3);
  // A peak column becomes a ridge brick.
  const peak = roofTop({ rows: 5.5, dir: 2, run: 1 }, 4.6, 4.6);
  assert.ok(peak.slope && isRidge(peak.slope.form));
  assert.equal(roofTop({ rows: 5.5, dir: 2, run: 1 }, 5.5, 4.6).slope!.form, 0);
});
