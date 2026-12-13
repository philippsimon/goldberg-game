import assert from 'node:assert/strict';
import { test } from 'node:test';

import { debugFromQuery, formatDebugStats } from './debugOverlay.ts';

test('the overlay starts on only when asked in the address', () => {
  assert.equal(debugFromQuery('?debug=1'), true);
  assert.equal(debugFromQuery('?quality=low&debug=true'), true);
  assert.equal(debugFromQuery('?debug=0'), false);
  assert.equal(debugFromQuery(''), false);
});

test('overlay text shows fps first, then rendering figures', () => {
  const text = formatDebugStats({
    fps: 59.6,
    frameMs: 16.78,
    drawnTriangles: 157148,
    studChunks: 45,
    quality: 'high',
  });
  assert.equal(text, 'FPS 60\n16.8 ms\n157k tris\nstuds 45 chunks\nquality high');
  assert.match(formatDebugStats({ fps: 5, frameMs: 200, drawnTriangles: 640, studChunks: 0, quality: 'low' }), /640 tris/);
});

test('overlay shows the lowest fps of the last minute and the slowest frame (REQ-032)', () => {
  const text = formatDebugStats({
    fps: 58,
    frameMs: 17.2,
    drawnTriangles: 2000,
    studChunks: 3,
    quality: 'low',
    minFps: 31,
    avgFps: 47.4,
    slowest: 'max 48 ms (meshes 20)',
    position: { x: 12.4, y: 150.2, z: -57.6 },
  });
  assert.equal(text.split('\n').at(-1), 'pos x 12 z -58 y 150');
  assert.equal(text.split('\n')[0], 'FPS 58 (min 60 s: 31, avg 47)');
  assert.equal(text.split('\n')[1], 'max 48 ms (meshes 20)');
});
