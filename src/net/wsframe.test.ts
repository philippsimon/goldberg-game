import assert from 'node:assert/strict';
import { test } from 'node:test';

import { decodeFrames, encodeClientFrame, encodeFrame, OP_PING, OP_TEXT } from './wsframe.ts';

const text = (s: string) => new TextEncoder().encode(s);

test('masked client frames decode, also when split and with long lengths (REQ-060)', () => {
  const a = encodeClientFrame(OP_TEXT, text('{"t":"start"}'));
  const big = encodeClientFrame(OP_TEXT, text('x'.repeat(300)));
  const ping = encodeClientFrame(OP_PING, new Uint8Array(0));
  const all = new Uint8Array([...a, ...big, ...ping]);
  const whole = decodeFrames(all);
  assert.equal(whole.frames.length, 3);
  assert.equal(new TextDecoder().decode(whole.frames[0]!.payload), '{"t":"start"}');
  assert.equal(whole.frames[1]!.payload.length, 300);
  assert.equal(whole.frames[2]!.op, OP_PING);
  assert.equal(whole.used, all.length);
  // Half a frame waits for the rest.
  const half = decodeFrames(all.subarray(0, a.length + 5));
  assert.equal(half.frames.length, 1);
  assert.equal(half.used, a.length);
});

test('server frames are unmasked with the right length bytes', () => {
  const f = encodeFrame(OP_TEXT, text('hi'));
  assert.deepEqual([...f], [0x81, 2, 104, 105]);
  assert.equal(encodeFrame(OP_TEXT, new Uint8Array(200))[1], 126);
  assert.throws(() => decodeFrames(f), /masked/);
});
