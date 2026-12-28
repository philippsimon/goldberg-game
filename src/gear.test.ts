import assert from 'node:assert/strict';
import { test } from 'node:test';

import { carBody, Fleet, shotDamage } from './cars.ts';
import { GEAR, type Gear, gearOf, JetHits, shoot, Trigger } from './gear.ts';
import { BLOCK_IDS } from './map/blocks.ts';
import { createWorld, setBlock, type VoxelWorld } from './map/model.ts';
import { PLATE_HEIGHT } from './map/scale.ts';
import { launch, type Projectile, stepProjectile } from './throwing.ts';
import { type VehicleKind, vehicleLook } from './vehicles.ts';

const idOf = (kind: VehicleKind): number => {
  let id = 0;
  while (vehicleLook(id).kind !== kind) id++;
  return id;
};

const GROUND = 6;
const FLOOR = GROUND * PLATE_HEIGHT;

function plain(): VoxelWorld {
  const world = createWorld(192, 192, 60, GROUND);
  for (let x = -96; x < 96; x++) {
    for (let z = -96; z < 96; z++) for (let y = 0; y < GROUND; y++) setBlock(world, x, y, z, BLOCK_IDS.street);
  }
  return world;
}

/** Where something flying comes down. */
function lands(world: VoxelWorld, p: Projectile, inTheWay?: (x: number, y: number, z: number) => boolean): { x: number; z: number } {
  for (let i = 0; i < 400; i++) {
    const burst = stepProjectile(p, 1 / 60, world, [], inTheWay);
    if (burst) return burst;
  }
  return assert.fail('still flying');
}

const at = (gear: Gear, n = 0, yaw = 0): Projectile => shoot({ x: 0, y: FLOOR, z: 0, yaw }, gear, n, 0, 0);

test('tank, fire engine and police car can do something, others not (REQ-101)', () => {
  assert.equal(gearOf(idOf('tank')), 'shell');
  assert.equal(gearOf(idOf('fire')), 'spray');
  assert.equal(gearOf(idOf('police')), 'balls');
  for (const kind of ['saloon', 'horse', 'coach'] as const) assert.equal(gearOf(idOf(kind)), null);
});

test('everything flies towards the front and lands in the picture (REQ-101)', () => {
  const world = plain();
  for (const gear of Object.keys(GEAR) as Gear[]) {
    const north = lands(world, at(gear));
    assert.ok(Math.abs(north.x) < 1 && north.z > 15, `${gear}: ${north.x}, ${north.z}`);
    const east = lands(world, at(gear, 0, Math.PI / 2));
    assert.ok(east.x > 15 && Math.abs(east.z) < 1, gear);
  }
  assert.ok(lands(world, at('shell')).z < 38);
});

test('the police car throws farther and more often than a player (REQ-101)', () => {
  const world = plain();
  const byHand = lands(world, launch([0, FLOOR + 4.2, 0], [0, 0, 1])).z;
  const byCar = Math.max(...[0, 1, 2].map((n) => lands(world, at('balls', n)).z));
  assert.ok(byCar > 1.4 * byHand, `${byCar} against ${byHand}`);
});

test('holding down shoots at the same pace at any frame rate (REQ-101)', () => {
  for (const fps of [10, 60]) {
    const trigger = new Trigger();
    let shots = 0;
    for (let i = 0; i < 6 * fps; i++) shots += trigger.update('balls', true, 1 / fps).length;
    assert.ok(Math.abs(shots - 6 / GEAR.balls.pause) <= 2, `${fps} fps: ${shots}`);
  }
  const trigger = new Trigger();
  assert.equal(trigger.update('shell', true, 1 / 60).length, 1);
  assert.equal(trigger.update('shell', true, 1 / 60).length, 0);
  // Waiting does not save up shots.
  for (let i = 0; i < 600; i++) trigger.update('shell', false, 1 / 60);
  assert.equal(trigger.update('shell', true, 1 / 60).length, 1);
  assert.equal(trigger.update(null, true, 5).length, 0);
});

test('the water jet counts a hit only now and then (REQ-101)', () => {
  const hits = new JetHits();
  assert.ok(hits.counts(4, 0.5));
  assert.ok(!hits.counts(4, 0.5));
  assert.ok(hits.counts(5, 0.5));
  hits.update(0.6);
  assert.ok(hits.counts(4, 0.5));
});

test('a shot stops at a car and damages it by its toughness (REQ-101)', () => {
  const world = plain();
  const p = at('shell');
  const burst = lands(world, p, (_x, y, z) => z >= 12 && y < FLOOR + 4);
  assert.ok(burst.z < 13);
  const hit = { x: 0, y: FLOOR + 2, z: 0 };
  const damage = (kind: VehicleKind, x = 0): number => shotDamage(carBody(idOf(kind), x, FLOOR, 0, 0), hit, 3.6);
  assert.ok(damage('chicken') >= 100);
  assert.ok(damage('saloon') > damage('fire') && damage('fire') > damage('tank'));
  assert.ok(damage('tank') > 0);
  assert.equal(damage('saloon', 20), 0);
});

test('a shot leaves the vehicle it comes from, also seen by others (REQ-101)', () => {
  const world = plain();
  const fleet = new Fleet(world);
  const parked = { y: FLOOR, yaw: 0, driver: null, damage: 0 };
  fleet.place({ ...parked, id: idOf('tank'), x: 0, z: 0 });
  fleet.place({ ...parked, id: idOf('fire'), x: 0, z: 22 });
  for (const gear of ['shell', 'spray'] as const) {
    const id = idOf(gear === 'shell' ? 'tank' : 'fire');
    const { x, z } = fleet.get(id)!;
    const p = shoot({ x, y: FLOOR, z, yaw: 0 }, gear, 0, 0, 0);
    assert.deepEqual(fleet.at(p.x, p.y, p.z), [id], gear);
  }
  const p = at('shell');
  const from = fleet.at(p.x, p.y, p.z);
  const burst = lands(world, p, (x, y, z) => fleet.at(x, y, z).some((id) => !from.includes(id)));
  assert.ok(burst.z > 13.5 && burst.z < 15, `stops at the fire engine, not in the tank: ${burst.z}`);
});
