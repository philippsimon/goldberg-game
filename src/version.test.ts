import assert from 'node:assert/strict';
import { test } from 'node:test';

import { APP_VERSION, isNewer, reloadUrl, versionLabel } from './version.ts';

test('version label with the build date, newer versions, reload address (REQ-074)', () => {
  assert.equal(APP_VERSION, 'dev');
  const built = new Date(2026, 11, 13, 9, 30).toISOString();
  assert.equal(versionLabel('0.1.0', built, 'de'), 'Version 0.1.0 · 13.12.2026');
  assert.equal(versionLabel('0.1.0', built, 'en'), 'Version 0.1.0 · 2026-12-13');
  assert.equal(versionLabel('dev', '', 'de'), 'Version dev');
  assert.ok(isNewer('0.1.0', '0.1.1'));
  assert.ok(isNewer('0.1.9', '0.2.0'));
  assert.ok(isNewer('0.9.0', '1.0.0'));
  assert.ok(!isNewer('0.1.1', '0.1.1'));
  assert.ok(!isNewer('0.2.0', '0.1.9'));
  assert.ok(!isNewer('dev', '0.1.0'));
  assert.equal(reloadUrl('https://x.test/game/?season=winter&v=3', '0.1.2'), 'https://x.test/game/?season=winter&v=0.1.2');
});
