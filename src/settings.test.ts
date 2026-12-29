import assert from 'node:assert/strict';
import { test } from 'node:test';

import { loadSettings, saveSettings, setLang, t, tr } from './settings.ts';

function memory(): { getItem(k: string): string | null; setItem(k: string, v: string): void } {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

test('settings are kept and broken values fall back (REQ-067)', () => {
  const store = memory();
  assert.deepEqual(loadSettings(store), { lang: 'de', debug: false, quality: 'auto', cornerShade: 100, sunShade: 100, sound: true });
  saveSettings(store, { lang: 'en', debug: true, quality: 'low', cornerShade: 40, sunShade: 0, sound: false });
  assert.deepEqual(loadSettings(store), { lang: 'en', debug: true, quality: 'low', cornerShade: 40, sunShade: 0, sound: false });
  store.setItem('goldberg-settings', '{"lang":"fr","quality":"ultra"');
  assert.deepEqual(loadSettings(store), { lang: 'de', debug: false, quality: 'auto', cornerShade: 100, sunShade: 100, sound: true });
  assert.deepEqual(loadSettings(null), { lang: 'de', debug: false, quality: 'auto', cornerShade: 100, sunShade: 100, sound: true });
});

test('shadow strengths are whole percentages from 0 to 100 (REQ-080)', () => {
  const store = memory();
  store.setItem('goldberg-settings', '{"cornerShade":250,"sunShade":-3}');
  const s = loadSettings(store);
  assert.equal(s.cornerShade, 100);
  assert.equal(s.sunShade, 0);
  store.setItem('goldberg-settings', '{"cornerShade":"x","sunShade":33.4}');
  assert.equal(loadSettings(store).cornerShade, 100);
  assert.equal(loadSettings(store).sunShade, 33);
});

test('texts show only the chosen language (REQ-067, REQ-007)', () => {
  setLang('de');
  assert.equal(tr('Einzelspieler / single player'), 'Einzelspieler');
  assert.equal(t('Treffer', 'hits'), 'Treffer');
  setLang('en');
  assert.equal(tr('Einzelspieler / single player'), 'Single player');
  assert.equal(tr('2×4 / 2×4 plate'), '2×4 plate');
  assert.equal(tr('Goldberg'), 'Goldberg');
  setLang('de');
});
