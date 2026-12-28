import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  Bumps,
  type CarBody,
  carBody,
  carOverlap,
  CAR_RESPAWN_SECONDS,
  type Crash,
  crashDamage,
  distanceToCar,
  type DriveInput,
  exitSpot,
  Fleet,
  forwardSpeed,
  REVERSE_SPEED,
  stepCar,
  stickDrive,
  STREET_CAR_IDS,
  SMASH_SPEED,
  streetParking,
  topCameraHeight,
} from './cars.ts';
import { BLOCK_IDS } from './map/blocks.ts';
import { createWorld, setBlock, type VoxelWorld } from './map/model.ts';
import { METERS_PER_STUD, PLATE_HEIGHT } from './map/scale.ts';
import { WRECKED } from './net/protocol.ts';
import { bodyFits, PLAYER_RADIUS } from './player.ts';
import { VEHICLE_KINDS, VEHICLES, type VehicleKind, vehicleLook, YARD_KINDS } from './vehicles.ts';

/** An id of each kind; most tests drive the plain car. */
const idOf = (kind: VehicleKind): number => {
  let id = 0;
  while (vehicleLook(id).kind !== kind) id++;
  return id;
};
const CAR = idOf('saloon');
const { length: CAR_LENGTH, width: CAR_WIDTH, height: CAR_HEIGHT, speed: CAR_SPEED } = VEHICLES.saloon;

const GROUND = 6;
const FLOOR = GROUND * PLATE_HEIGHT;

/** 192 x 192 studs of street around the start point. */
function plain(id: number = BLOCK_IDS.street): VoxelWorld {
  const world = createWorld(192, 192, 60, GROUND);
  for (let x = -96; x < 96; x++) {
    for (let z = -96; z < 96; z++) {
      for (let y = 0; y < GROUND; y++) setBlock(world, x, y, z, y === GROUND - 1 ? id : BLOCK_IDS.dirt);
    }
  }
  return world;
}

function wall(world: VoxelWorld, z: number, plates: number): void {
  for (let x = -96; x < 96; x++) for (let y = 0; y < plates; y++) setBlock(world, x, GROUND + y, z, BLOCK_IDS.wall);
}

const GO: DriveInput = { throttle: 1, steer: 0, handbrake: false };
const IDLE: DriveInput = { throttle: 0, steer: 0, handbrake: false };

function drive(world: VoxelWorld, car: CarBody, input: DriveInput, seconds: number, others: CarBody[] = []): CarBody {
  for (let t = 0; t < seconds; t += 1 / 60) car = stepCar(world, car, input, 1 / 60, others);
  return car;
}

test('a car speeds up forwards, brakes, and backs up slowly (REQ-094)', () => {
  const world = plain();
  let car = drive(world, carBody(CAR, 0, FLOOR, -80, 0), GO, 1);
  assert.ok(forwardSpeed(car) > 20 && car.z > -70 && Math.abs(car.x) < 1e-6);
  car = drive(world, car, GO, 1.2);
  assert.ok(forwardSpeed(car) <= CAR_SPEED + 1e-6 && forwardSpeed(car) > CAR_SPEED * 0.9);
  car = drive(world, car, { ...GO, throttle: -1 }, 0.8);
  assert.ok(forwardSpeed(car) < 15, 'brakes harder than it speeds up');
  car = drive(world, car, { ...GO, throttle: -1 }, 2);
  assert.ok(Math.abs(forwardSpeed(car) + REVERSE_SPEED) < 0.5);
  car = drive(world, car, IDLE, 3);
  assert.equal(forwardSpeed(car), 0);
});

test('steering turns a moving car only, right for positive', () => {
  const world = plain();
  const still = drive(world, carBody(CAR, 0, FLOOR, 0, 0), { ...IDLE, steer: 1 }, 1);
  assert.equal(still.yaw, 0);
  const car = drive(world, carBody(CAR, 0, FLOOR, -40, 0), { ...GO, steer: 1 }, 1);
  assert.ok(car.yaw > 0.5 && car.x > 1);
  const back = drive(world, carBody(CAR, 0, FLOOR, 0, 0), { throttle: -1, steer: 1, handbrake: false }, 1);
  assert.ok(back.yaw < 0, 'in reverse the nose swings the other way');
});

test('the handbrake makes the car slide', () => {
  const world = plain();
  const fast: CarBody = { ...carBody(CAR, 0, FLOOR, -60, 0), vz: 40 };
  const slide = (c: CarBody): number => Math.abs(c.vx * Math.cos(c.yaw) - c.vz * Math.sin(c.yaw));
  const bend = drive(world, fast, { throttle: 0, steer: 1, handbrake: false }, 0.4);
  const drift = drive(world, fast, { throttle: 0, steer: 1, handbrake: true }, 0.4);
  assert.ok(slide(drift) > 2 * slide(bend));
});

test('walls stop a car, kerbs of one brick do not', () => {
  const high = plain();
  wall(high, 20, 9);
  const stopped = drive(high, carBody(CAR, 0, FLOOR, 0, 0), GO, 4);
  assert.ok(stopped.z + CAR_LENGTH / 2 <= 20.2, `nose at the wall, z ${stopped.z}`);
  const low = plain();
  wall(low, 20, 3);
  const over = drive(low, carBody(CAR, 0, FLOOR, 0, 0), GO, 2);
  assert.ok(over.z > 30, 'drives over a kerb');
  assert.ok(Math.abs(over.y - FLOOR) < 1e-6, 'and down again');
});

test('a car slides along a wall and can leave it again', () => {
  const world = plain();
  wall(world, 20, 9);
  const along = drive(world, carBody(CAR, -60, FLOOR, 8, 1), GO, 2);
  assert.ok(along.x > -40, `gets on along the wall, x ${along.x}`);
  const away = drive(world, along, { ...GO, throttle: -1 }, 2);
  assert.ok(Math.hypot(away.x - along.x, away.z - along.z) > 3);
});

test('a car waits at ground that is still loading', () => {
  const world = plain();
  // Chunk z 32..47 is not there yet.
  for (let cx = 0; cx < world.chunksX; cx++) world.chunks[8 * world.chunksX + cx] = undefined;
  const car = drive(world, carBody(CAR, 0, FLOOR, 0, 0), GO, 3);
  assert.ok(car.z + CAR_LENGTH / 2 <= 32.2);
  assert.ok(Math.abs(car.y - FLOOR) < 1e-6);
});

test('a car falls off a ledge and lands', () => {
  const world = plain();
  for (let x = -10; x < 10; x++) for (let z = -20; z < 0; z++) for (let y = 0; y < 12; y++) setBlock(world, x, GROUND + y, z, BLOCK_IDS.wall);
  const car = drive(world, carBody(CAR, 0, FLOOR + 12 * PLATE_HEIGHT, -10, 0), GO, 2);
  assert.ok(Math.abs(car.y - FLOOR) < 1e-6);
});

test('slower on grass than on the street', () => {
  const grass = drive(plain(BLOCK_IDS.grass), carBody(CAR, 0, FLOOR, -80, 0), GO, 2.5);
  assert.ok(forwardSpeed(grass) < CAR_SPEED * 0.7);
});

test('cars do not drive through each other', () => {
  const world = plain();
  const parked = carBody(CAR, 0, FLOOR, 30, Math.PI / 2);
  const car = drive(world, carBody(CAR, 0, FLOOR, 0, 0), GO, 3, [parked]);
  assert.ok(carOverlap(car, parked) < 0.5);
  assert.ok(car.z < 30);
  // Above each other is not touching.
  assert.equal(carOverlap(parked, { ...parked, y: FLOOR + CAR_HEIGHT }), 0);
});

test('a stick points where the car goes on the screen', () => {
  const north = carBody(CAR, 0, 0, 0, 0);
  assert.deepEqual(stickDrive(0, 0, north), { throttle: 0, steer: 0 });
  assert.ok(stickDrive(0, 1, north).throttle === 1 && Math.abs(stickDrive(0, 1, north).steer) < 1e-9);
  assert.ok(stickDrive(1, 0, north).steer > 0.9);
  assert.ok(stickDrive(0, -1, north).throttle < 0, 'behind the car: back up');
  // Whatever the start, it ends up heading there.
  const world = plain();
  let car = carBody(CAR, 0, FLOOR, 0, 0);
  for (let t = 0; t < 2.5; t += 1 / 60) car = stepCar(world, car, { ...stickDrive(-0.7, -0.7, car), handbrake: false }, 1 / 60);
  assert.ok(car.vx < -5 && car.vz < -5);
});

test('getting out puts the driver on a free side, never in a wall', () => {
  const world = plain();
  const car = carBody(CAR, 0, FLOOR, 0, 0);
  const left = exitSpot(world, car)!;
  assert.ok(left.x < -CAR_WIDTH / 2, 'the driver side first');
  for (let z = -10; z < 10; z++) for (let y = 0; y < 15; y++) setBlock(world, -4, GROUND + y, z, BLOCK_IDS.wall);
  const right = exitSpot(world, car)!;
  assert.ok(right.x > CAR_WIDTH / 2 && bodyFits(world, right.x, right.y, right.z));
  assert.ok(distanceToCar(car, right.x, right.z) >= PLAYER_RADIUS);
  // Bricked in on every side.
  for (let i = -8; i <= 8; i++) {
    for (let y = 0; y < 15; y++) {
      for (const x of [-3, 3]) setBlock(world, x, GROUND + y, i, BLOCK_IDS.wall);
      for (const z of [-7, 6]) setBlock(world, i, GROUND + y, z, BLOCK_IDS.wall);
    }
  }
  assert.equal(exitSpot(world, car), null);
});

test('a bit of everything stands near the start on even ground', () => {
  const world = plain();
  const fleet = new Fleet(world);
  fleet.parkAround({ x: 0, y: FLOOR, z: 0 });
  const cars = fleet.within(0, 0, 90);
  assert.equal(cars.length, YARD_KINDS.length);
  assert.equal(new Set(cars.map((c) => vehicleLook(c.id).kind)).size, YARD_KINDS.length);
  for (const a of cars) {
    assert.ok(Math.hypot(a.x, a.z) >= 16, 'not on the player');
    for (const b of cars) if (a !== b) assert.equal(carOverlap(a, b), 0);
  }
  // The same for everyone in a group game.
  const again = new Fleet(world);
  again.parkAround({ x: 0, y: FLOOR, z: 0 });
  assert.deepEqual(again.within(0, 0, 90), cars);
});

test('street cars stand on the right side, far enough apart, once loaded', () => {
  const m = METERS_PER_STUD;
  const street = { name: 'Teststraße', width: 7, line: [[0, -90 * m], [0, 900 * m]] as Array<[number, number]> };
  const path = { ...street, name: 'Weg', width: 2, line: [[50 * m, -90 * m], [50 * m, 900 * m]] as Array<[number, number]> };
  const spots = streetParking([street, path]);
  assert.ok(spots.length >= 5);
  for (const s of spots) {
    assert.ok(s.id >= STREET_CAR_IDS);
    assert.ok(s.x > 0 && s.x + vehicleLook(s.id).spec.width / 2 <= 7 / m / 2, 'inside the right half');
    for (const o of spots) if (o !== s) assert.ok(Math.hypot(o.x - s.x, o.z - s.z) >= 149);
  }
  const fleet = new Fleet(plain());
  fleet.parkAt(spots);
  fleet.settle(0, 0, 90);
  const parked = fleet.within(0, 0, 200);
  assert.ok(parked.length >= 1);
  assert.ok(parked.every((c) => Math.abs(c.y - FLOOR) < 1e-6));
  // Not on a lawn or against a wall.
  const lawn = new Fleet(plain(BLOCK_IDS.grass));
  lawn.parkAt(spots);
  lawn.settle(0, 0, 90);
  assert.equal(lawn.within(0, 0, 200).length, 0);
});

test('only a free car close by can be entered', () => {
  const fleet = new Fleet(plain());
  fleet.place({ id: CAR, x: 0, y: FLOOR, z: 0, yaw: 0, driver: null, damage: 0 });
  assert.equal(fleet.reachable(4, FLOOR, 0)?.id, CAR);
  assert.equal(fleet.reachable(9, FLOOR, 0), null);
  assert.equal(fleet.reachable(4, FLOOR + 20, 0), null, 'not from a roof above');
  fleet.place({ id: CAR, x: 0, y: FLOOR, z: 0, yaw: 0, driver: 7, damage: 0 });
  assert.equal(fleet.reachable(4, FLOOR, 0), null);
});

test('players walk around cars, and out of one they are in', () => {
  const fleet = new Fleet(plain());
  fleet.place({ id: CAR, x: 0, y: FLOOR, z: 0, yaw: 0, driver: null, damage: 0 });
  const at = { x: 4, z: 0 };
  assert.deepEqual(fleet.walkAround(at, { x: 2.9, y: FLOOR, z: 0.2 }), { x: 4, z: 0.2 });
  assert.deepEqual(fleet.walkAround({ x: 1, z: 0 }, { x: 1.2, y: FLOOR, z: 0 }), { x: 1.2, z: 0 });
  // On a roof high above it does not matter.
  assert.deepEqual(fleet.walkAround(at, { x: 2.9, y: FLOOR + 8, z: 0 }), { x: 2.9, z: 0 });
});

test('the camera above goes up with the speed', () => {
  assert.ok(topCameraHeight(CAR_SPEED) > topCameraHeight(0) + 20);
  assert.equal(topCameraHeight(-10), topCameraHeight(10));
});

test('a driven car only pushes players aside, and never into a wall (REQ-096)', () => {
  const world = plain();
  const fleet = new Fleet(world);
  fleet.place({ id: CAR, x: 0, y: FLOOR, z: 0, yaw: 0, driver: 2, damage: 0 });
  const out = fleet.pushAside({ x: 1, y: FLOOR, z: 4 });
  assert.ok(out.x >= CAR_WIDTH / 2 + PLAYER_RADIUS && Math.abs(out.z - 4) < 1e-9);
  for (let z = -10; z < 10; z++) for (let y = 0; y < 15; y++) setBlock(world, 3, GROUND + y, z, BLOCK_IDS.wall);
  assert.deepEqual(fleet.pushAside({ x: 1, y: FLOOR, z: 4 }), { x: 1, z: 4 });
  // A parked car moves nobody.
  fleet.place({ id: CAR, x: 0, y: FLOOR, z: 0, yaw: 0, driver: null, damage: 0 });
  assert.deepEqual(fleet.pushAside({ x: -1, y: FLOOR, z: 4 }), { x: -1, z: 4 });
});

test('a fast car scores once for each player it hits (REQ-096)', () => {
  const bumps = new Bumps();
  const car = { ...carBody(CAR, 0, FLOOR, 0, 0), vz: 30 };
  const near = [{ id: 2, x: 0, y: FLOOR, z: 4 }];
  const far = [{ id: 2, x: 0, y: FLOOR, z: 40 }];
  assert.deepEqual(bumps.update({ ...car, vz: 5 }, near, 0.1), [], 'not at walking pace');
  assert.deepEqual(bumps.update(car, near, 0.1), [2]);
  for (let i = 0; i < 50; i++) assert.deepEqual(bumps.update(car, near, 0.1), [], 'not again while touching');
  bumps.update(car, far, 0.1);
  assert.deepEqual(bumps.update(car, near, 0.1), [], 'nor right after');
  for (let i = 0; i < 31; i++) bumps.update(car, far, 0.1);
  assert.deepEqual(bumps.update(car, near, 0.1), [2]);
});

test('every kind stands along the streets, tanks and fire engines are rare (REQ-098)', () => {
  const count = new Map<VehicleKind, number>();
  for (let id = STREET_CAR_IDS; id < STREET_CAR_IDS + 400; id++) {
    const { kind } = vehicleLook(id);
    count.set(kind, (count.get(kind) ?? 0) + 1);
  }
  for (const kind of VEHICLE_KINDS) assert.ok((count.get(kind) ?? 0) > 0, kind);
  assert.ok(count.get('tank')! < count.get('horse')! && count.get('fire')! < count.get('saloon')!);
});

test('every kind drives, turns, and gets out of a dead end (REQ-098)', () => {
  const world = plain();
  for (const kind of VEHICLE_KINDS) {
    const start = carBody(CAR, 0, FLOOR, -40, 0);
    const car = drive(world, { ...start, id: idOf(kind) }, GO, 1.5);
    assert.ok(car.z > -30 && forwardSpeed(car) <= VEHICLES[kind].speed + 1e-6, kind);
    const bend = drive(world, car, { ...GO, steer: 1 }, 1);
    assert.ok(bend.yaw > 0.3, kind);
    assert.ok(exitSpot(world, bend), kind);
  }
});

test('a fast car breaks what is in the way and drives on, a slow one stops (REQ-097)', () => {
  const run = (vz: number): { car: CarBody; crashes: Crash[] } => {
    const world = plain();
    wall(world, 20, 9);
    const crashes: Crash[] = [];
    let car: CarBody = { ...carBody(CAR, 0, FLOOR, 13, 0), vz };
    for (let t = 0; t < 0.6; t += 1 / 60) {
      car = stepCar(world, car, IDLE, 1 / 60, [], (crash) => {
        crashes.push(crash);
        for (const [x, y, z] of crash.cells) setBlock(world, x, y, z, BLOCK_IDS.air);
        return true;
      });
    }
    return { car, crashes };
  };
  const fast = run(40);
  assert.equal(fast.crashes.length, 1);
  assert.ok(fast.crashes[0]!.impact > 35);
  // The foot of the wall goes too, nothing is left to bump over.
  assert.ok(fast.crashes[0]!.cells.some(([, y]) => y === GROUND));
  assert.ok(fast.car.z > 25 && forwardSpeed(fast.car) < 30, 'through, but slower');
  const slow = run(SMASH_SPEED - 2);
  assert.equal(slow.crashes.length, 0);
  assert.ok(slow.car.z + CAR_LENGTH / 2 <= 20.2);
});

test('scraping along a wall does not break it', () => {
  const world = plain();
  wall(world, 20, 9);
  let crashes = 0;
  let car: CarBody = { ...carBody(CAR, -60, FLOOR, 16, Math.PI / 2 - 0.1), vx: 45, vz: 5 };
  for (let t = 0; t < 1; t += 1 / 60) {
    car = stepCar(world, car, GO, 1 / 60, [], () => {
      crashes++;
      return false;
    });
  }
  assert.equal(crashes, 0);
  assert.ok(car.x > -30);
});

test('each kind lasts through a different number of crashes (REQ-098)', () => {
  const crashes = (kind: VehicleKind): number => Math.ceil(WRECKED / crashDamage(idOf(kind), 30, true));
  assert.ok(crashes('chicken') < crashes('saloon'));
  assert.ok(crashes('saloon') < crashes('cow'));
  assert.ok(crashes('cow') < crashes('fire') && crashes('fire') < crashes('tank'));
  assert.ok(crashDamage(CAR, 40, false) > crashDamage(CAR, 40, true), 'a hard stop hurts more');
});

test('a broken car disappears and a new one comes to its old spot (REQ-097)', () => {
  const fleet = new Fleet(plain());
  fleet.parkAround({ x: 0, y: FLOOR, z: 0 });
  const home = { ...fleet.get(CAR)! };
  fleet.place({ ...home, x: 70, driver: 1, damage: 60 });
  const broken = { ...home, x: 80, driver: null, damage: WRECKED };
  assert.equal(fleet.place(broken), true);
  assert.equal(fleet.place(broken), false, 'the echo from the server changes nothing');
  assert.equal(fleet.get(CAR), undefined);
  fleet.update(CAR_RESPAWN_SECONDS - 1);
  assert.equal(fleet.get(CAR), undefined);
  // Not into another car standing there.
  fleet.place({ ...home, id: 0 });
  fleet.update(2);
  assert.equal(fleet.get(CAR), undefined);
  fleet.place({ ...home, id: 0, x: 60 });
  fleet.update(1);
  assert.deepEqual(fleet.get(CAR), home);
});

test('after a reconnect the server decides where cars are (REQ-095)', () => {
  const fleet = new Fleet(plain());
  fleet.parkAround({ x: 0, y: FLOOR, z: 0 });
  const home = { ...fleet.get(CAR)! };
  fleet.place({ ...home, x: 70 });
  fleet.place({ ...fleet.get(0)!, x: 75 });
  fleet.sync([{ ...fleet.get(1)!, x: 50 }], 0);
  assert.deepEqual(fleet.get(CAR), home);
  assert.equal(fleet.get(1)!.x, 50);
  assert.equal(fleet.get(0)!.x, 75, 'the own car stays under way');
});
