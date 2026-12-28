import assert from 'node:assert/strict';
import { test } from 'node:test';

import { newCode, PROTOCOL, RESUME_GRACE_MS, ranking, validCode } from './protocol.ts';
import { MAX_GAMES, MAX_WAITING_MS, type Outgoing, Rooms } from './room.ts';

const joinedCode = (out: Outgoing[]): string => {
  const m = out.find((o) => o.msg.t === 'joined')!.msg;
  return m.t === 'joined' ? m.code : '';
};

test('six-digit codes (REQ-059)', () => {
  let n = 0;
  const seq = [0.123456, 0.123456, 0.5];
  const code = newCode((c) => c === '123456', () => seq[n++]!);
  assert.equal(code, '500000');
  assert.ok(validCode('012345'));
  assert.ok(!validCode('12345'));
  assert.ok(!validCode('12345a'));
});

test('create, join with the code, player limit, start by the creator (REQ-059, REQ-061)', () => {
  const rooms = new Rooms(() => 0);
  const code = joinedCode(rooms.handle(1, { t: 'create', maxPlayers: 2, minutes: 7, season: 'summer' }));
  assert.ok(validCode(code));
  assert.deepEqual(rooms.handle(9, { t: 'join', code: '999999' === code ? '999998' : '999999' })[0]!.msg, { t: 'error', reason: 'unknown' });
  // Too few to start.
  assert.deepEqual(rooms.handle(1, { t: 'start' })[0]!.msg, { t: 'error', reason: 'too-few' });
  const joined = rooms.handle(2, { t: 'join', code });
  assert.equal(joined[0]!.msg.t, 'joined');
  assert.ok(joined.some((o) => o.to === 1 && o.msg.t === 'players'), 'the creator sees the new player');
  assert.deepEqual(rooms.handle(3, { t: 'join', code })[0]!.msg, { t: 'error', reason: 'full' });
  assert.deepEqual(rooms.handle(2, { t: 'start' })[0]!.msg, { t: 'error', reason: 'not-host' });
  const started = rooms.handle(1, { t: 'start' });
  assert.equal(started.length, 2);
  assert.deepEqual(started[0]!.msg, { t: 'started', remaining: 7 * 60_000 });
});

test('edits are kept for the round and sent to the others (REQ-060)', () => {
  const rooms = new Rooms(() => 0);
  const code = joinedCode(rooms.handle(1, { t: 'create', maxPlayers: 4, minutes: 5, season: 'summer' }));
  const edit = { op: 'break' as const, x: 1, y: 2, z: 3 };
  assert.deepEqual(rooms.handle(1, { t: 'edit', edit }), []);
  const late = rooms.handle(2, { t: 'join', code })[0]!.msg;
  assert.ok(late.t === 'joined' && late.edits.length === 1, 'a later player gets the edits');
  const out = rooms.handle(2, { t: 'edit', edit });
  assert.deepEqual(out, [{ to: 1, msg: { t: 'edit', id: 2, edit } }]);
});

test('every hit counts, nobody drops out, rounds end with a ranking (REQ-062, REQ-065)', () => {
  let now = 0;
  const rooms = new Rooms(() => now);
  const code = joinedCode(rooms.handle(1, { t: 'create', maxPlayers: 3, minutes: 5, season: 'winter' }));
  rooms.handle(2, { t: 'join', code });
  // No hits before the round starts.
  assert.deepEqual(rooms.handle(1, { t: 'hit', target: 2 }), []);
  rooms.handle(1, { t: 'start' });
  for (let i = 0; i < 5; i++) rooms.handle(1, { t: 'hit', target: 2 });
  assert.equal(rooms.handle(2, { t: 'hit', target: 1 })[0]!.msg.t, 'hit', 'the hit player plays on');
  now = 5000;
  assert.deepEqual(rooms.tick(), []);
  now = 5 * 60_000;
  const ended = rooms.tick();
  const m = ended[0]!.msg;
  assert.ok(m.t === 'ended');
  assert.deepEqual(m.ranking.map((r) => [r.id, r.points]), [
    // Two points per hit on a player (REQ-091).
    [1, 10],
    [2, 2],
  ]);
  assert.equal(rooms.gameCount, 0, 'the round is forgotten');
});

test('the ranking puts most hits first', () => {
  const r = ranking([
    { id: 1, slot: 0, points: 1, host: true },
    { id: 2, slot: 1, points: 4, host: false },
  ]);
  assert.deepEqual(r.map((p) => p.id), [2, 1]);
});

test('when the creator leaves another player can start', () => {
  const rooms = new Rooms(() => 0);
  const code = joinedCode(rooms.handle(1, { t: 'create', maxPlayers: 4, minutes: 5, season: 'summer' }));
  rooms.handle(2, { t: 'join', code });
  rooms.handle(3, { t: 'join', code });
  rooms.handle(1, { t: 'leave' });
  assert.equal(rooms.handle(2, { t: 'start' })[0]!.msg.t, 'started');
});

test('a dropped player keeps their place and can come back (REQ-086)', () => {
  let now = 0;
  let n = 0;
  const rooms = new Rooms(() => now, Math.random, undefined, () => `secret${++n}`);
  const created = rooms.handle(1, { t: 'create', maxPlayers: 4, minutes: 5, season: 'winter' });
  const code = joinedCode(created);
  const first = created[0]!.msg;
  assert.ok(first.t === 'joined' && first.token === 'secret1');
  assert.equal(first.protocol, PROTOCOL, 'the server says its message version (REQ-092)');
  rooms.handle(2, { t: 'join', code });
  rooms.handle(1, { t: 'start' });
  rooms.handle(1, { t: 'hit', target: 2 });
  // The host's connection drops (e.g. switching apps to share the link).
  assert.deepEqual(rooms.disconnect(1), [], 'nobody is told yet');
  assert.deepEqual(rooms.handle(5, { t: 'resume', code, token: 'wrong' }), [{ to: 5, msg: { t: 'error', reason: 'gone' } }]);
  now = 60_000;
  rooms.handle(2, { t: 'edit', edit: { op: 'break', x: 1, y: 2, z: 3 } });
  const back = rooms.handle(7, { t: 'resume', code, token: 'secret1' });
  const joined = back[0]!.msg;
  assert.equal(back[0]!.to, 7);
  assert.ok(joined.t === 'joined');
  assert.equal(joined.you, 7);
  assert.equal(joined.token, 'secret1');
  assert.equal(joined.edits.length, 1, 'gets the edits made meanwhile');
  assert.equal(joined.remaining, 4 * 60_000);
  const me = joined.players.find((p) => p.id === 7)!;
  assert.ok(me.host && me.points === 2 && me.slot === 0, 'same colour, host role and points');
  assert.ok(back.some((o) => o.to === 2 && o.msg.t === 'left' && o.msg.id === 1), 'the others swap the teddy');
  assert.equal(rooms.handle(7, { t: 'hit', target: 2 })[0]!.msg.t, 'hit', 'plays on under the new connection');
});

test('a dropped player who does not come back leaves after the grace time (REQ-086)', () => {
  let now = 0;
  const rooms = new Rooms(() => now);
  const code = joinedCode(rooms.handle(1, { t: 'create', maxPlayers: 4, minutes: 5, season: 'summer' }));
  rooms.handle(2, { t: 'join', code });
  rooms.handle(3, { t: 'join', code });
  rooms.disconnect(1);
  now = RESUME_GRACE_MS - 1;
  assert.deepEqual(rooms.tick(), []);
  now = RESUME_GRACE_MS;
  const out = rooms.tick();
  assert.ok(out.some((o) => o.to === 2 && o.msg.t === 'left' && o.msg.id === 1));
  assert.equal(rooms.handle(2, { t: 'start' })[0]!.msg.t, 'started', 'another player became host');
});

test('every player of a game gets the same snow amount (REQ-071)', () => {
  let weather = 0.5;
  const rooms = new Rooms(() => 0, Math.random, () => weather);
  const created = rooms.handle(1, { t: 'create', maxPlayers: 4, minutes: 5, season: 'winter' });
  const code = joinedCode(created);
  // A later change applies to new games only.
  weather = 2;
  const joined = rooms.handle(2, { t: 'join', code })[0]!.msg;
  const first = created.find((o) => o.msg.t === 'joined')!.msg;
  assert.ok(first.t === 'joined' && joined.t === 'joined');
  assert.equal(first.snow, 0.5);
  assert.equal(joined.snow, 0.5);
  weather = 99;
  const other = rooms.handle(3, { t: 'create', maxPlayers: 2, minutes: 5, season: 'winter' })[0]!.msg;
  assert.ok(other.t === 'joined' && other.snow === 3, 'kept within the limit');
});

test('joining needs the same app version as the creator (REQ-074)', () => {
  const rooms = new Rooms(() => 0);
  const code = joinedCode(rooms.handle(1, { t: 'create', maxPlayers: 4, minutes: 5, season: 'summer', version: '0.1.0' }));
  assert.deepEqual(rooms.handle(2, { t: 'join', code, version: '0.0.9' })[0]!.msg, { t: 'error', reason: 'version' });
  assert.deepEqual(rooms.handle(3, { t: 'join', code })[0]!.msg, { t: 'error', reason: 'version' });
  assert.equal(rooms.handle(4, { t: 'join', code, version: '0.1.0' })[0]!.msg.t, 'joined');
});

test('the host runs the gingerbread men; hits go to the host, holds to the player (REQ-087)', () => {
  const rooms = new Rooms(() => 0);
  const code = joinedCode(rooms.handle(1, { t: 'create', maxPlayers: 3, minutes: 5, season: 'winter' }));
  rooms.handle(2, { t: 'join', code });
  const mob = { id: -1, x: 1, y: 2, z: 3, yaw: 0, speed: 1, alive: true, holding: false, hits: 2 };
  // Nothing before the round starts.
  assert.deepEqual(rooms.handle(1, { t: 'mobs', mobs: [mob] }), []);
  rooms.handle(1, { t: 'start' });
  assert.deepEqual(rooms.handle(1, { t: 'mobs', mobs: [mob] }), [{ to: 2, msg: { t: 'mobs', mobs: [mob] } }]);
  assert.deepEqual(rooms.handle(2, { t: 'mobs', mobs: [mob] }), [], 'only from the host');
  // Only numbers and flags are passed on.
  const odd = { ...mob, x: 'text', extra: 'no' } as unknown as typeof mob;
  const cleaned = rooms.handle(1, { t: 'mobs', mobs: [odd] })[0]!.msg;
  assert.deepEqual(cleaned, { t: 'mobs', mobs: [{ ...mob, x: 0 }] });
  const hit = rooms.handle(2, { t: 'mobhit', mob: -1 });
  assert.ok(hit.some((o) => o.to === 1 && o.msg.t === 'mobhit' && o.msg.mob === -1 && o.msg.by === 2), 'to the host');
  assert.deepEqual(rooms.handle(2, { t: 'mobhit', mob: 2 }), [], 'players are not gingerbread men');
  const hold = rooms.handle(1, { t: 'hold', target: 2, seconds: 5 });
  assert.ok(hold.some((o) => o.to === 2 && o.msg.t === 'hold' && o.msg.seconds === 5));
  assert.deepEqual(rooms.handle(2, { t: 'hold', target: 1, seconds: 5 }), [], 'only the host');
  const long = rooms.handle(1, { t: 'hold', target: 2, seconds: 99 }).find((o) => o.msg.t === 'hold')!.msg;
  assert.deepEqual(long, { t: 'hold', seconds: 10 });
});

test('points: hits, a bonus for breaking a gingerbread man, minus two for being held (REQ-091)', () => {
  const rooms = new Rooms(() => 0);
  const code = joinedCode(rooms.handle(1, { t: 'create', maxPlayers: 3, minutes: 5, season: 'winter' }));
  rooms.handle(2, { t: 'join', code });
  rooms.handle(1, { t: 'start' });
  const pointsOf = (out: Outgoing[], id: number): number | undefined => {
    let last: number | undefined;
    for (const o of out) if (o.to === 1 && o.msg.t === 'score' && o.msg.id === id) last = o.msg.points;
    return last;
  };
  // A player hit, then a gingerbread man hit by player 2 and its breaking.
  assert.equal(rooms.handle(2, { t: 'hit', target: 1 }).find((o) => o.to === 1)!.msg.t, 'hit');
  assert.equal(pointsOf(rooms.handle(2, { t: 'mobhit', mob: -3 }), 2), 3, 'two for the player hit, one for the gingerbread hit');
  assert.equal(pointsOf(rooms.handle(1, { t: 'mobbroken', by: 2 }), 2), 4);
  assert.deepEqual(rooms.handle(2, { t: 'mobbroken', by: 2 }), [], 'only the host reports breaking');
  // Held: two points less, but never below zero; the host's own hold too.
  assert.equal(pointsOf(rooms.handle(1, { t: 'hold', target: 2, seconds: 5 }), 2), 2);
  const own = rooms.handle(1, { t: 'hold', target: 1, seconds: 5 });
  assert.equal(pointsOf(own, 1), 0);
  assert.ok(!own.some((o) => o.msg.t === 'hold'), 'the host holds itself');
  // The host's own gingerbread hit counts but is not sent back.
  const mine = rooms.handle(1, { t: 'mobhit', mob: -1 });
  assert.equal(pointsOf(mine, 1), 1);
  assert.ok(!mine.some((o) => o.msg.t === 'mobhit'));
});

/** A running round of two players; returns the rooms and the resume token of player 2. */
function round(): { rooms: Rooms; code: string; token: string } {
  const rooms = new Rooms(() => 0);
  const code = joinedCode(rooms.handle(1, { t: 'create', maxPlayers: 3, minutes: 5, season: 'summer' }));
  const joined = rooms.handle(2, { t: 'join', code })[0]!.msg;
  rooms.handle(1, { t: 'start' });
  return { rooms, code, token: joined.t === 'joined' ? joined.token : '' };
}
const parked = { id: 3, x: 10, y: 2, z: -5, yaw: 1, driver: null, damage: 0 };

test('one player gets a car, a second one is told it is taken (REQ-095)', () => {
  const { rooms } = round();
  const taken = { t: 'car' as const, car: { ...parked, driver: 1 } };
  assert.deepEqual(rooms.handle(1, { t: 'enter', car: parked }), [
    { to: 1, msg: taken },
    { to: 2, msg: taken },
  ]);
  assert.deepEqual(rooms.handle(2, { t: 'enter', car: parked }), [{ to: 2, msg: taken }]);
  // Nobody drives two cars, and only the driver can park it.
  assert.deepEqual(rooms.handle(1, { t: 'enter', car: { ...parked, id: 4 } }), []);
  assert.deepEqual(rooms.handle(2, { t: 'exit', car: parked }), []);
  const there = { ...parked, x: 50 };
  assert.deepEqual(rooms.handle(1, { t: 'exit', car: there })[1], { to: 2, msg: { t: 'car', car: there } });
  // The next driver starts where it was left, whatever they say.
  const out = rooms.handle(2, { t: 'enter', car: parked })[0]!.msg;
  assert.deepEqual(out, { t: 'car', car: { ...there, driver: 2, damage: 0 } });
});

test('cars need a running round and real numbers (REQ-095)', () => {
  const rooms = new Rooms(() => 0);
  rooms.handle(1, { t: 'create', maxPlayers: 2, minutes: 5, season: 'summer' });
  assert.deepEqual(rooms.handle(1, { t: 'enter', car: parked }), []);
  const { rooms: running } = round();
  assert.deepEqual(running.handle(1, { t: 'enter', car: { ...parked, x: NaN } }), []);
  assert.deepEqual(running.handle(1, { t: 'enter', car: { ...parked, id: -1 } }), []);
  const extra = { ...parked, note: 'free text' };
  const msg = running.handle(1, { t: 'enter', car: extra })[0]!.msg;
  assert.ok(msg.t === 'car' && !('note' in msg.car));
});

test('a dropped or leaving driver parks the car where it was last (REQ-095)', () => {
  const { rooms, code, token } = round();
  rooms.handle(2, { t: 'enter', car: parked });
  rooms.handle(2, { t: 'pos', pose: { x: 77, y: 3, z: 8, yaw: 2, speed: 20, air: false, car: 3, damage: 35 } });
  const left = { id: 3, x: 77, y: 3, z: 8, yaw: 2, driver: null, damage: 35 };
  assert.deepEqual(rooms.disconnect(2), [{ to: 1, msg: { t: 'car', car: left } }]);
  const back = rooms.handle(5, { t: 'resume', code, token })[0]!.msg;
  assert.ok(back.t === 'joined');
  assert.deepEqual(back.cars, [left]);
  rooms.handle(5, { t: 'enter', car: left });
  assert.ok(rooms.handle(5, { t: 'leave' }).some((o) => o.to === 1 && o.msg.t === 'car' && o.msg.car.driver === null));
});

test('a broken car is forgotten so that its replacement can be driven (REQ-097)', () => {
  const { rooms } = round();
  rooms.handle(1, { t: 'enter', car: parked });
  const broken = { ...parked, x: 90, damage: 100 };
  assert.deepEqual(rooms.handle(1, { t: 'exit', car: broken })[1], { to: 2, msg: { t: 'car', car: broken } });
  const again = rooms.handle(2, { t: 'enter', car: parked })[0]!.msg;
  assert.deepEqual(again, { t: 'car', car: { ...parked, driver: 2 } });
});

test('tank shots: damage of parked cars stays, broken ones are forgotten (REQ-101)', () => {
  const { rooms } = round();
  // Shot at before anyone drove it: every game knows, the server not yet.
  const shot = rooms.handle(1, { t: 'enter', car: { ...parked, damage: 60 } })[0]!.msg;
  assert.ok(shot.t === 'car' && shot.car.damage === 60);
  // Nobody can remove a car someone drives.
  rooms.handle(2, { t: 'wreck', car: parked.id });
  assert.deepEqual(rooms.handle(2, { t: 'enter', car: parked })[0]!.msg, shot);
  rooms.handle(1, { t: 'exit', car: { ...parked, x: 90, damage: 60 } });
  rooms.handle(2, { t: 'wreck', car: parked.id });
  assert.deepEqual(rooms.handle(2, { t: 'enter', car: parked })[0]!.msg, { t: 'car', car: { ...parked, driver: 2 } });
});

test('a tank shot at a gingerbread man gives one point and tells the host to break it (REQ-101)', () => {
  const { rooms } = round();
  const out = rooms.handle(2, { t: 'mobhit', mob: -1, smash: true });
  assert.ok(out.some((o) => o.to === 1 && o.msg.t === 'mobhit' && o.msg.smash === true));
  assert.ok(out.some((o) => o.msg.t === 'score' && o.msg.id === 2 && o.msg.points === 1));
});

test('the server keeps and passes on only well-formed changes (REQ-103)', () => {
  const rooms = new Rooms(() => 0);
  const code = joinedCode(rooms.handle(1, { t: 'create', maxPlayers: 4, minutes: 5, season: 'summer' }));
  rooms.handle(2, { t: 'join', code });
  const broken = { op: 'break', x: 'far' } as never;
  assert.deepEqual(rooms.handle(1, { t: 'edit', edit: broken }), []);
  assert.deepEqual(rooms.handle(1, { t: 'pos', pose: null as never }), []);
  assert.deepEqual(rooms.handle(1, { t: 'throw', throw: {} as never }), []);
  const late = rooms.handle(3, { t: 'join', code })[0]!.msg;
  assert.ok(late.t === 'joined' && late.edits.length === 0);
});

test('games are limited and do not wait for ever (REQ-103)', () => {
  let now = 0;
  const rooms = new Rooms(() => now);
  const create = (id: number) => rooms.handle(id, { t: 'create', maxPlayers: 4, minutes: 5, season: 'summer' });
  for (let id = 1; id <= MAX_GAMES; id++) create(id);
  assert.deepEqual(create(999), [{ to: 999, msg: { t: 'error', reason: 'busy' } }]);
  now = MAX_WAITING_MS;
  const out = rooms.tick();
  assert.equal(rooms.gameCount, 0);
  assert.equal(out.length, MAX_GAMES);
  assert.deepEqual(out[0], { to: 1, msg: { t: 'error', reason: 'gone' } });
  assert.equal(create(1)[0]!.msg.t, 'joined', 'free for a new game');
});
