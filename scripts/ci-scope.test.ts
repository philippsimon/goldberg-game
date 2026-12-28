import assert from 'node:assert/strict';
import { test } from 'node:test';

import { scopeOf, withoutVersion } from './ci-scope.ts';

test('docs run no tests, only requirements check their index (REQ-105)', () => {
  const nothing = { code: false, tests: [], play: false, requirements: false };
  assert.deepEqual(scopeOf(['docs/workflow.md', 'README.md', '.github/workflows/pages.yml']), nothing);
  assert.deepEqual(scopeOf(['docs/requirements/REQ-001.md']), { ...nothing, requirements: true });
});

test('the server is tested without the game in a browser (REQ-105)', () => {
  for (const file of ['scripts/server.ts', 'src/net/room.ts', 'src/net/clean.ts']) {
    const { code, tests, play } = scopeOf([file]);
    assert.ok(code && !play, file);
    assert.ok(tests.includes('scripts/server.test.ts'), file);
    assert.ok(!tests.includes('src/touch.test.ts'), file);
  }
});

test('what the game and the server share is played in a browser too (REQ-105)', () => {
  const { tests, play } = scopeOf(['src/net/protocol.ts']);
  assert.ok(play && tests.includes('scripts/server.test.ts'));
});

test('a change of the game skips the tests of other parts (REQ-105)', () => {
  const { tests, play } = scopeOf(['src/touch.ts']);
  assert.ok(play && tests.includes('src/touch.test.ts'));
  assert.ok(!tests.includes('scripts/server.test.ts'));
});

test('packages, maps and CI itself check everything (REQ-105)', () => {
  for (const file of ['package.json', 'maps/goldberg.yaml', 'index.html', '.github/workflows/ci.yml']) {
    const { tests, play } = scopeOf([file]);
    assert.ok(play && tests.includes('src/touch.test.ts') && tests.includes('scripts/server.test.ts'), file);
  }
});

test('a raised version is no change of the packages (REQ-105)', () => {
  const lock = (version: string, dep: string): string =>
    JSON.stringify({ version, packages: { '': { version }, 'node_modules/x': { version: dep } } });
  assert.equal(withoutVersion(lock('1.0.0', '2.0.0')), withoutVersion(lock('1.0.1', '2.0.0')));
  assert.notEqual(withoutVersion(lock('1.0.0', '2.0.0')), withoutVersion(lock('1.0.0', '2.0.1')));
});
