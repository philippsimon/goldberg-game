import assert from 'node:assert/strict';
import { test } from 'node:test';

import { APP_VERSION, isNewer, otherCopyUrl, reloadUrl, versionLabel } from './version.ts';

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

test('the released and the pre-release copy (REQ-102)', () => {
  const built = new Date(2026, 11, 28, 9, 30).toISOString();
  assert.equal(versionLabel('0.3.0', built, 'de', true), 'Vorabversion 0.3.0 · 28.12.2026');
  assert.equal(versionLabel('0.3.0', built, 'en', true), 'Pre-release version 0.3.0 · 2026-12-28');
  assert.equal(otherCopyUrl('https://x.test/game/?season=winter', '0.3.0', false), 'https://x.test/game/preview/?season=winter&v=0.3.0');
  assert.equal(otherCopyUrl('https://x.test/game/index.html', '0.3.0', false), 'https://x.test/game/preview/?v=0.3.0');
  assert.equal(otherCopyUrl('https://x.test/game/preview/?v=0.3.0', '0.2.0', true), 'https://x.test/game/?v=0.2.0');
});
