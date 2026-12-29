import assert from 'node:assert/strict';
import { test } from 'node:test';

import { vehicleLook, YARD_KINDS } from '../vehicles.ts';
import { type Effect, EFFECTS } from './effects.ts';
import type { Sounds } from './gameSound.ts';
import { hearing, HEARING_RANGE, Pauses } from './hearing.ts';
import { engineHz, VehicleSounds } from './vehicleSounds.ts';

const me = { x: 10, z: 20, yaw: 0 };

test('sounds get quieter with distance and end at the range (REQ-106)', () => {
  assert.deepEqual(hearing(me, me), { gain: 1, pan: 0 });
  const near = hearing(me, { x: 10, z: 40 })!;
  const far = hearing(me, { x: 10, z: 100 })!;
  assert.ok(near.gain < 1 && near.gain > far.gain && far.gain > 0);
  assert.equal(hearing(me, { x: 10, z: 20 + HEARING_RANGE }), null);
});

test('sounds come from the side they are on (REQ-106)', () => {
  // Facing +z, +x is on the right.
  assert.ok(hearing(me, { x: 40, z: 20 })!.pan > 0);
  assert.ok(hearing(me, { x: -20, z: 20 })!.pan < 0);
  assert.ok(hearing({ ...me, yaw: Math.PI }, { x: 40, z: 20 })!.pan < 0);
  assert.ok(Math.abs(hearing({ ...me, yaw: Math.PI / 2 }, { x: 40, z: 20 })!.pan) < 1e-9);
});

test('the same sound pauses, others do not wait for it (REQ-106)', () => {
  const pauses = new Pauses();
  assert.equal(pauses.take('brick', 1, 0.5), true);
  assert.equal(pauses.take('brick', 1.4, 0.5), false);
  assert.equal(pauses.take('moo', 1.4, 0.5), true);
  assert.equal(pauses.take('brick', 1.5, 0.5), true);
});

test('effects are short and can be played: pitches above zero (REQ-106)', () => {
  for (const [name, effect] of Object.entries(EFFECTS) as Array<[string, Effect]>) {
    for (const p of effect.parts) {
      assert.ok(p.from > 0 && p.to > 0 && p.level > 0 && p.level <= 1, name);
      assert.ok(p.at + p.length <= 1.5, name);
      assert.ok((p.hold ?? 0) < 1, name);
    }
  }
});

/** Writes down what would sound. */
function recorder(): { sounds: Sounds; log: string[] } {
  const log: string[] = [];
  return { log, sounds: { play: (name) => void log.push(name), sustain: (_key, name) => void log.push(name) } };
}
const yard = (kind: (typeof YARD_KINDS)[number]) => ({ id: YARD_KINDS.indexOf(kind), x: 0, z: 0 });

test('engines rise with speed, big ones are deeper (REQ-106)', () => {
  assert.ok(engineHz('saloon', 40) > engineHz('saloon', 10));
  assert.equal(engineHz('saloon', -10), engineHz('saloon', 10));
  assert.ok(engineHz('tank', 0) < engineHz('mini', 0));
});

test('cars hum, animals step only while moving (REQ-106)', () => {
  const { sounds, log } = recorder();
  const vehicles = new VehicleSounds(sounds);
  vehicles.drive({ ...yard('saloon'), speed: 0 });
  vehicles.drive({ ...yard('horse'), speed: 0 });
  vehicles.drive({ ...yard('horse'), speed: 20 });
  vehicles.drive({ ...yard('chicken'), speed: 20 });
  assert.deepEqual(log, ['engine', 'hoof', 'patter']);
});

test('every vehicle has a horn, animals their voice (REQ-106)', () => {
  const { sounds, log } = recorder();
  const vehicles = new VehicleSounds(sounds);
  for (const kind of ['sport', 'police', 'fire', 'tank', 'cow', 'horse', 'chicken'] as const) vehicles.horn(yard(kind));
  assert.deepEqual(log, ['horn', 'siren', 'siren', 'bigHorn', 'moo', 'neigh', 'cluck']);
});

test('only animals standing around call by themselves (REQ-106)', () => {
  const { sounds, log } = recorder();
  const parked = YARD_KINDS.map((kind) => yard(kind));
  new VehicleSounds(sounds, () => 0).idle(parked, 0.02);
  assert.equal(log.length, parked.filter((p) => vehicleLook(p.id).spec.animal).length);
  new VehicleSounds(sounds, () => 0.99).idle(parked, 0.02);
  assert.equal(log.length, 3);
});
