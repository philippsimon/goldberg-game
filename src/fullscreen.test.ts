import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  canFullscreen,
  type FullscreenDoc,
  isFullscreen,
  isStandalone,
  toggleFullscreen,
} from './fullscreen.ts';

test('fullscreen support: standard API, WebKit prefix, or none (iPhone)', () => {
  const req = async (): Promise<void> => undefined;
  assert.equal(canFullscreen({ fullscreenEnabled: true }, { requestFullscreen: req }), true);
  assert.equal(
    canFullscreen({ webkitFullscreenEnabled: true }, { webkitRequestFullscreen: () => undefined }),
    true,
  );
  assert.equal(canFullscreen({}, {}), false);
  assert.equal(canFullscreen({ fullscreenEnabled: false }, { requestFullscreen: req }), false);
});

test('toggle enters, then leaves fullscreen', async () => {
  const el = {} as Element;
  const doc: FullscreenDoc = {
    fullscreenEnabled: true,
    fullscreenElement: null,
    exitFullscreen: async () => {
      doc.fullscreenElement = null;
    },
  };
  const target = {
    requestFullscreen: async () => {
      doc.fullscreenElement = el;
    },
  };
  await toggleFullscreen(doc, target);
  assert.equal(isFullscreen(doc), true);
  await toggleFullscreen(doc, target);
  assert.equal(isFullscreen(doc), false);
});

test('a refused request is ignored', async () => {
  const doc: FullscreenDoc = { fullscreenEnabled: true, fullscreenElement: null };
  await toggleFullscreen(doc, {
    requestFullscreen: async () => {
      throw new Error('refused');
    },
  });
  assert.equal(isFullscreen(doc), false);
});

test('home screen app mode is detected', () => {
  const mm = (match: string) => (q: string) => ({ matches: q.includes(match) });
  assert.equal(isStandalone(undefined, true), true);
  assert.equal(isStandalone(mm('standalone'), undefined), true);
  assert.equal(isStandalone(mm('fullscreen'), false), true);
  assert.equal(isStandalone(mm('browser'), false), false);
});
