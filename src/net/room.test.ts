import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LIVES, newCode, ranking, validCode } from './protocol.ts';
import { type Outgoing, Rooms } from './room.ts';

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

test('hits take lives, soaked players come back, rounds end with a ranking (REQ-062, REQ-065)', () => {
  let now = 0;
  const rooms = new Rooms(() => now);
  const code = joinedCode(rooms.handle(1, { t: 'create', maxPlayers: 3, minutes: 5, season: 'winter' }));
  rooms.handle(2, { t: 'join', code });
  // No hits before the round starts.
  assert.deepEqual(rooms.handle(1, { t: 'hit', target: 2 }), []);
  rooms.handle(1, { t: 'start' });
  for (let i = 0; i < LIVES; i++) rooms.handle(1, { t: 'hit', target: 2 });
  assert.deepEqual(rooms.handle(1, { t: 'hit', target: 2 }), [], 'no hits on a soaked player');
  now = 5000;
  const back = rooms.tick();
  const players = back.find((o) => o.msg.t === 'players')!.msg;
  assert.ok(players.t === 'players' && players.players.every((p) => p.lives === LIVES));
  now = 5 * 60_000;
  const ended = rooms.tick();
  const m = ended[0]!.msg;
  assert.ok(m.t === 'ended');
  assert.deepEqual(m.ranking.map((r) => [r.id, r.hits]), [
    [1, LIVES],
    [2, 0],
  ]);
  assert.equal(rooms.gameCount, 0, 'the round is forgotten');
});

test('the ranking puts most hits first', () => {
  const r = ranking([
    { id: 1, slot: 0, lives: 3, hits: 1, host: true },
    { id: 2, slot: 1, lives: 3, hits: 4, host: false },
  ]);
  assert.deepEqual(r.map((p) => p.id), [2, 1]);
});

test('when the creator leaves another player can start', () => {
  const rooms = new Rooms(() => 0);
  const code = joinedCode(rooms.handle(1, { t: 'create', maxPlayers: 4, minutes: 5, season: 'summer' }));
  rooms.handle(2, { t: 'join', code });
  rooms.handle(3, { t: 'join', code });
  rooms.disconnect(1);
  assert.equal(rooms.handle(2, { t: 'start' })[0]!.msg.t, 'started');
});
