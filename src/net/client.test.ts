import assert from 'node:assert/strict';
import { test } from 'node:test';

import { connectTimeout, formatTime, inviteLink, joinCodeFrom, serverUrl, withoutJoin } from './client.ts';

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

test('an invitation link carries the code and the server, nothing else (REQ-085)', () => {
  const page = 'https://user.github.io/goldberg-game/?season=winter&debug=1&server=wss%3A%2F%2Fs.example#x';
  const link = inviteLink(page, '465724');
  assert.equal(link, 'https://user.github.io/goldberg-game/?server=wss%3A%2F%2Fs.example&join=465724');
  assert.equal(inviteLink('https://user.github.io/goldberg-game/', '012345'), 'https://user.github.io/goldberg-game/?join=012345');
  assert.equal(joinCodeFrom(new URL(link).search), '465724');
  assert.equal(joinCodeFrom('?join=465%20724'), '465724');
  assert.equal(joinCodeFrom('?join=12ab56'), null);
  assert.equal(joinCodeFrom(''), null);
  assert.equal(withoutJoin(link), 'https://user.github.io/goldberg-game/?server=wss%3A%2F%2Fs.example');
});

test('time left shows minutes and seconds (REQ-065)', () => {
  assert.equal(formatTime(5 * 60_000), '5:00');
  assert.equal(formatTime(65_400), '1:06');
  assert.equal(formatTime(-5), '0:00');
});
