import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { connect, type Socket } from 'node:net';
import { after, before, test } from 'node:test';

import { decodeFrames, encodeClientFrame, OP_CLOSE, OP_TEXT } from '../src/net/wsframe.ts';

const ORIGIN = 'https://game.example';
const MAX_CONNECTIONS = 5;
let server: ChildProcess;
let port = 0;

before(async () => {
  const env = { ...process.env, PORT: '0', ALLOWED_ORIGINS: ORIGIN, MAX_CONNECTIONS: String(MAX_CONNECTIONS) };
  server = spawn(process.execPath, ['--import', 'tsx', 'scripts/server.ts'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  const line = await new Promise<string>((resolve) => server.stdout!.once('data', (d) => resolve(String(d))));
  port = Number(/:(\d+)\s*$/.exec(line)![1]);
});
after(() => server.kill());

/** A raw connection that asked for a WebSocket. */
function open(origin = ORIGIN): Socket {
  const socket = connect(port, '127.0.0.1');
  socket.on('error', () => undefined);
  socket.write(
    `GET / HTTP/1.1\r\nHost: test\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGVzdA==\r\nOrigin: ${origin}\r\n\r\n`,
  );
  return socket;
}

const firstData = (socket: Socket) => new Promise<Buffer>((resolve) => socket.once('data', resolve));
const closed = (socket: Socket) => new Promise<void>((resolve) => void socket.once('close', () => resolve()));
const text = (msg: unknown) => encodeClientFrame(OP_TEXT, new TextEncoder().encode(JSON.stringify(msg)));

/** Whether a new player can still create a game. */
async function works(): Promise<boolean> {
  const socket = open();
  await firstData(socket);
  socket.write(text({ t: 'create', maxPlayers: 2, minutes: 5, season: 'summer' }));
  const { frames } = decodeServerFrame(await firstData(socket));
  socket.destroy();
  return frames.includes('"joined"');
}

/** Server frames are unmasked, which decodeFrames refuses: read as text. */
function decodeServerFrame(data: Buffer): { frames: string } {
  assert.throws(() => decodeFrames(data), /masked/);
  return { frames: data.toString('utf8') };
}

test('refused connections that break off do not end the server (REQ-103)', async () => {
  assert.match(String(await firstData(open('https://other.example'))), /^HTTP\/1\.1 403/);
  for (let i = 0; i < 20; i++) {
    const socket = open('https://other.example');
    socket.write('x'.repeat(100_000));
    await new Promise((resolve) => setTimeout(resolve, i % 5));
    socket.resetAndDestroy();
  }
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(server.exitCode, null);
  assert.ok(await works());
});

test('messages after the end, oversized and too many ones close the connection (REQ-103)', async () => {
  const create = text({ t: 'create', maxPlayers: 2, minutes: 5, season: 'summer' });
  const attempts = [
    Buffer.concat([encodeClientFrame(OP_CLOSE, new Uint8Array(0)), create]),
    Buffer.from(encodeClientFrame(OP_TEXT, new Uint8Array(20_000))),
    Buffer.concat(Array.from({ length: 1500 }, () => text({ t: 'none' }))),
  ];
  for (const bytes of attempts) {
    const socket = open();
    await firstData(socket);
    const end = closed(socket);
    let answer = '';
    socket.on('data', (d) => (answer += d.toString('utf8')));
    socket.write(bytes);
    await end;
    assert.doesNotMatch(answer, /joined/);
  }
  assert.ok(await works());
});

test('connections are limited (REQ-103)', async () => {
  // Earlier connections may take a moment to be noticed as closed.
  await new Promise((resolve) => setTimeout(resolve, 200));
  const held = Array.from({ length: MAX_CONNECTIONS }, () => open());
  for (const socket of held) assert.match(String(await firstData(socket)), /^HTTP\/1\.1 101/);
  assert.match(String(await firstData(open())), /^HTTP\/1\.1 503/);
  for (const socket of held) socket.destroy();
});
