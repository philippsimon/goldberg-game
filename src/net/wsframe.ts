/**
 * The few WebSocket frames the test server needs (REQ-060, decision
 * multiplayer-local-test-server): masked frames from browsers, unmasked
 * frames back; text, ping, pong and close. Not a general library.
 */

export const OP_TEXT = 1;
export const OP_CLOSE = 8;
export const OP_PING = 9;
export const OP_PONG = 10;

/** Largest frame accepted from a client (a message is small JSON). */
export const MAX_FRAME = 1 << 20;

export interface Frame {
  op: number;
  payload: Uint8Array;
}

/** An unmasked server frame. */
export function encodeFrame(op: number, payload: Uint8Array): Uint8Array {
  const n = payload.length;
  const head = n < 126 ? 2 : n < 65536 ? 4 : 10;
  const out = new Uint8Array(head + n);
  out[0] = 0x80 | op;
  if (n < 126) {
    out[1] = n;
  } else if (n < 65536) {
    out[1] = 126;
    out[2] = n >> 8;
    out[3] = n & 255;
  } else {
    out[1] = 127;
    const view = new DataView(out.buffer);
    view.setUint32(2, Math.floor(n / 2 ** 32));
    view.setUint32(6, n >>> 0);
  }
  out.set(payload, head);
  return out;
}

export function encodeText(text: string): Uint8Array {
  return encodeFrame(OP_TEXT, new TextEncoder().encode(text));
}

/**
 * Read whole frames from the start of `buf`. Returns the frames and how
 * many bytes they used; a frame not complete yet waits for more bytes.
 * Throws on frames this server does not accept (unmasked, fragmented,
 * too large).
 */
export function decodeFrames(buf: Uint8Array): { frames: Frame[]; used: number } {
  const frames: Frame[] = [];
  let at = 0;
  for (;;) {
    if (buf.length - at < 2) break;
    const b0 = buf[at]!;
    const b1 = buf[at + 1]!;
    if ((b0 & 0x80) === 0) throw new Error('fragmented frames are not supported');
    if ((b1 & 0x80) === 0) throw new Error('client frames must be masked');
    let len = b1 & 0x7f;
    let p = at + 2;
    if (len === 126) {
      if (buf.length - p < 2) break;
      len = (buf[p]! << 8) | buf[p + 1]!;
      p += 2;
    } else if (len === 127) {
      if (buf.length - p < 8) break;
      const view = new DataView(buf.buffer, buf.byteOffset + p, 8);
      len = view.getUint32(0) * 2 ** 32 + view.getUint32(4);
      p += 8;
    }
    if (len > MAX_FRAME) throw new Error('frame too large');
    if (buf.length - p < 4 + len) break;
    const mask = buf.subarray(p, p + 4);
    p += 4;
    const payload = new Uint8Array(len);
    for (let i = 0; i < len; i++) payload[i] = buf[p + i]! ^ mask[i & 3]!;
    frames.push({ op: b0 & 0x0f, payload });
    at = p + len;
  }
  return { frames, used: at };
}

/** A masked client frame (tests). */
export function encodeClientFrame(op: number, payload: Uint8Array, mask = [1, 2, 3, 4]): Uint8Array {
  const plain = encodeFrame(op, payload);
  const head = plain.length - payload.length;
  const out = new Uint8Array(plain.length + 4);
  out.set(plain.subarray(0, head));
  out[1] = out[1]! | 0x80;
  out.set(mask, head);
  for (let i = 0; i < payload.length; i++) out[head + 4 + i] = payload[i]! ^ mask[i & 3]!;
  return out;
}
