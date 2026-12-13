import assert from 'node:assert/strict';
import { test } from 'node:test';

import { connectTimeout, formatTime, serverUrl } from './client.ts';

test('the test server is on port 8787 of the game host, or ?server= (REQ-060)', () => {
  assert.equal(serverUrl('', 'localhost'), 'ws://localhost:8787');
  assert.equal(serverUrl('', '192.168.1.20'), 'ws://192.168.1.20:8787');
  assert.equal(serverUrl('?server=ws://10.0.0.2:9000', 'localhost'), 'ws://10.0.0.2:9000');
  // Only WebSocket addresses are taken.
  assert.equal(serverUrl('?server=http://evil.example', 'localhost'), 'ws://localhost:8787');
});

test('pages served over https use the built-in public server (REQ-084)', () => {
  const pub = 'wss://goldberg.example.onrender.com';
  assert.equal(serverUrl('', 'user.github.io', true, pub), pub);
  // Local and LAN tests keep the computer's server; ?server= wins.
  assert.equal(serverUrl('', 'localhost', false, pub), 'ws://localhost:8787');
  assert.equal(serverUrl('?server=ws://10.0.0.2:9000', 'user.github.io', true, pub), 'ws://10.0.0.2:9000');
  // Without a built-in server nothing changes.
  assert.equal(serverUrl('', 'user.github.io', true, ''), 'ws://user.github.io:8787');
  assert.equal(connectTimeout(pub), 90_000);
  assert.equal(connectTimeout('ws://localhost:8787'), 5000);
});

test('time left shows minutes and seconds (REQ-065)', () => {
  assert.equal(formatTime(5 * 60_000), '5:00');
  assert.equal(formatTime(65_400), '1:06');
  assert.equal(formatTime(-5), '0:00');
});
