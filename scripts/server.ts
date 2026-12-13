/**
 * Multiplayer test server (REQ-060): a WebSocket server on the
 * developer's computer for group games (REQ-059), built on Node's own
 * modules (decision multiplayer-local-test-server). Everything stays in
 * memory; nothing is logged about players.
 *
 *   npm run server            # ws://localhost:8787
 *   PORT=9000 npm run server
 *   SNOW=0.5 npm run server   # snow amount of new games (REQ-071)
 *   ALLOWED_ORIGINS=https://user.github.io npm run server  # hosted (REQ-084)
 */

import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { Socket } from 'node:net';
import type { ClientMessage } from '../src/net/protocol.ts';
import { type Outgoing, Rooms } from '../src/net/room.ts';
import { SNOW_SHARE } from '../src/map/snow.ts';
import { decodeFrames, encodeFrame, encodeText, OP_CLOSE, OP_PING, OP_PONG, OP_TEXT } from '../src/net/wsframe.ts';

const PORT = Number(process.env.PORT ?? 8787);
/**
 * Pages allowed to connect (REQ-084), comma separated, e.g.
 * ALLOWED_ORIGINS=https://user.github.io on a hosted server; unset: any
 * (local tests).
 */
const ALLOWED = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

// Snow amount of new games (REQ-071): SNOW=0.5 npm run server; default 1/6.
const SNOW = process.env.SNOW === undefined ? null : Number(process.env.SNOW);
const rooms = new Rooms(Date.now, Math.random, () => SNOW ?? SNOW_SHARE);
const sockets = new Map<number, Socket>();
let nextId = 1;

function deliver(out: Outgoing[]): void {
  for (const { to, msg } of out) {
    const socket = sockets.get(to);
    if (socket && !socket.destroyed) socket.write(encodeText(JSON.stringify(msg)));
  }
}

function parse(text: string): ClientMessage | null {
  try {
    const msg = JSON.parse(text) as { t?: unknown };
    return msg && typeof msg.t === 'string' ? (msg as ClientMessage) : null;
  } catch {
    return null;
  }
}

const server = createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('Goldberg multiplayer test server\n');
});

server.on('upgrade', (req, socket: Socket) => {
  const key = req.headers['sec-websocket-key'];
  if (typeof key !== 'string' || req.headers.upgrade?.toLowerCase() !== 'websocket') {
    socket.destroy();
    return;
  }
  if (ALLOWED.length > 0 && !ALLOWED.includes(String(req.headers.origin ?? ''))) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return;
  }
  const accept = createHash('sha1').update(key + GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  socket.setNoDelay(true);
  const id = nextId++;
  sockets.set(id, socket);
  let pending: Uint8Array = new Uint8Array(0);
  const close = () => {
    if (!sockets.delete(id)) return;
    deliver(rooms.disconnect(id));
    socket.destroy();
  };
  socket.on('data', (chunk: Buffer) => {
    const buf = new Uint8Array(pending.length + chunk.length);
    buf.set(pending);
    buf.set(chunk, pending.length);
    try {
      const { frames, used } = decodeFrames(buf);
      pending = buf.slice(used);
      for (const f of frames) {
        if (f.op === OP_TEXT) {
          const msg = parse(new TextDecoder().decode(f.payload));
          if (msg) deliver(rooms.handle(id, msg));
        } else if (f.op === OP_PING) {
          socket.write(encodeFrame(OP_PONG, f.payload));
        } else if (f.op === OP_CLOSE) {
          socket.write(encodeFrame(OP_CLOSE, new Uint8Array(0)));
          close();
        }
      }
    } catch {
      close();
    }
  });
  socket.on('close', close);
  socket.on('error', close);
});

setInterval(() => deliver(rooms.tick()), 500);

server.listen(PORT, () => {
  console.log(`Goldberg multiplayer test server on ws://localhost:${PORT}`);
});
