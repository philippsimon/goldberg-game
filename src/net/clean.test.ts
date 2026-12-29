import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cleanCar, cleanEdit, cleanMobs, cleanPose, cleanThrow } from './clean.ts';

const piece = { id: 5, x: 1, y: 3, z: -2, w: 2, h: 3, d: 4 };

test('edits of the game pass unchanged (REQ-103)', () => {
  for (const op of ['break', 'fell', 'blast']) assert.deepEqual(cleanEdit({ op, x: 1, y: 2, z: -3 }), { op, x: 1, y: 2, z: -3 });
  for (const p of [piece, { ...piece, w: 8, h: 6, d: 4, duplo: true }, { ...piece, slope: { dir: 3, kind: 'ridge25' } }]) {
    assert.deepEqual(cleanEdit({ op: 'place', piece: p }), { op: 'place', piece: p });
  }
});

test('malformed edits are refused and unknown fields dropped (REQ-103)', () => {
  const bad = [
    null,
    'place',
    { op: 'other', x: 1, y: 2, z: 3 },
    { op: 'break', x: 1, y: 2 },
    { op: 'break', x: 1.5, y: 2, z: 3 },
    { op: 'blast', x: 1e9, y: 2, z: 3 },
    { op: 'place' },
    { op: 'place', piece: { ...piece, w: 1e9 } },
    { op: 'place', piece: { ...piece, h: 0 } },
    { op: 'place', piece: { ...piece, id: 256 } },
    { op: 'place', piece: { ...piece, slope: null } },
    { op: 'place', piece: { ...piece, slope: { dir: 0, kind: 'toString' } } },
    { op: 'place', piece: { ...piece, slope: { dir: 4, kind: 'slope45' } } },
  ];
  for (const edit of bad) assert.equal(cleanEdit(edit), null, JSON.stringify(edit));
  assert.deepEqual(cleanEdit({ op: 'break', x: 1, y: 2, z: 3, more: 'x' }), { op: 'break', x: 1, y: 2, z: 3 });
});

test('poses and throws keep their fields, broken ones are refused (REQ-103)', () => {
  const pose = { x: 1.5, y: 2, z: 3, yaw: -1, speed: 4, air: true, car: 7, damage: 2, spray: true, horn: true };
  assert.deepEqual(cleanPose(pose), pose);
  const walking = { x: 1, y: 2, z: 3, yaw: 0, speed: 0, air: false };
  assert.deepEqual(cleanPose({ ...walking, more: 1 }), walking);
  for (const bad of [null, {}, { ...pose, x: null }, { ...pose, yaw: '1' }]) assert.equal(cleanPose(bad), null);
  const shot = { kind: 'shell', x: 1, y: 2, z: 3, vx: 60, vy: 1, vz: 0 };
  assert.deepEqual(cleanThrow(shot), shot);
  for (const bad of [undefined, { ...shot, kind: 'other' }, { ...shot, vx: 1e9 }]) assert.equal(cleanThrow(bad), null);
});

test('cars and gingerbread men keep numbers only (REQ-087, REQ-095, REQ-103)', () => {
  assert.equal(cleanCar(null), null);
  assert.equal(cleanCar({ id: 1, x: 'a', y: 0, z: 0, yaw: 0 }), null);
  assert.deepEqual(cleanCar({ id: 1, x: 1, y: 0, z: 0, yaw: 0, damage: -3, driver: 9 }), { id: 1, x: 1, y: 0, z: 0, yaw: 0, damage: 0, driver: null });
  assert.deepEqual(cleanMobs('no'), []);
  const mobs = cleanMobs([null, { id: 5 }, { id: -999 }, { id: -2, x: 'a', alive: true }]);
  assert.deepEqual(mobs, [{ id: -2, x: 0, y: 0, z: 0, yaw: 0, speed: 0, alive: true, holding: false, hits: 0 }]);
});
