import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildingRun, type RoofColumn, roofColumn, roofCourses, roofPlanes, withPitch } from './roofs.ts';
import { TOP_FORM } from './slopes.ts';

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
});

test('roof columns become courses of real slope bricks (REQ-042)', () => {
  const line = (rows: number[], dirs: Array<0 | 1>) => {
    const cols = new Map<number, RoofColumn>();
    rows.forEach((r, x) => cols.set(x, { rows: r + 0.5, dir: dirs[x]!, run: 1 }));
    return roofCourses(cols, 100);
  };
  // A shed roof falling to +x: courses of 2, 3 and 5 columns.
  const shed = line([3, 3, 2, 2, 2, 1, 1, 1, 1, 1], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const forms = [...Array(10).keys()].map((x) => shed.tops.get(x)!.slope?.form ?? -1);
  // Top course: stud row and a 45° slope; then an 18° slope whose stud
  // row lies under column 1; then a flat brick, a stud row and 18°.
  assert.deepEqual(forms, [TOP_FORM, 1, 4, 5, 6, -1, TOP_FORM, 4, 5, 6]);
  assert.deepEqual(shed.studs, [{ c: 1, row: 2, dir: 0 }]);
  // Two faces meeting with one column each on the same row: a ridge brick.
  const gable = line([1, 2, 2, 1], [1, 1, 0, 0]);
  assert.deepEqual(
    [0, 1, 2, 3].map((x) => gable.tops.get(x)!.slope),
    [
      { dir: 1, form: 1 },
      { dir: 1, form: 1 },
      { dir: 0, form: 1 },
      { dir: 0, form: 1 },
    ],
  );
  assert.deepEqual(gable.studs, [
    { c: 1, row: 1, dir: 1 },
    { c: 2, row: 1, dir: 0 },
  ]);
});

test('a building keeps one roof angle; surfaces keep their eaves (REQ-041)', () => {
  // Faces of 40° and 50°: together closest to the 45° slope brick.
  const t40 = Math.tan((40 * Math.PI) / 180);
  const t50 = Math.tan((50 * Math.PI) / 180);
  const planes = roofPlanes([
    [[0, 0, 0], [6, 0, 0], [6, 3, 3 * t40], [0, 3, 3 * t40]],
    [[0, 3, 3 * t50], [6, 3, 3 * t50], [6, 6, 0], [0, 6, 0]],
  ]);
  assert.equal(buildingRun(planes), 1);
  // A 30° roof takes the 25° brick (two studs per brick).
  const t30 = Math.tan(Math.PI / 6);
  assert.equal(buildingRun(roofPlanes([[[0, 0, 0], [6, 0, 0], [6, 3, 3 * t30], [0, 3, 3 * t30]]])), 2);
  // Turned to one brick per stud (1.2 m per metre), the eaves stay at 0.
  const fixed = withPitch(planes, 1);
  for (const p of fixed) {
    assert.ok(Math.abs(Math.hypot(p.ge, p.gn) - 1.2) < 1e-9);
    const low = Math.min(...p.poly.map(([e, n]) => p.h0 + p.ge * e + p.gn * n));
    assert.ok(Math.abs(low) < 1e-9);
  }
});
