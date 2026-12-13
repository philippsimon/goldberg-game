import assert from 'node:assert/strict';
import { test } from 'node:test';

import { aoBrightness, AO_LEVELS } from './chunkMesh.ts';
import { shadowDarkness, SHADOW_MAP_SIZE, SHADOW_RADIUS, snapToTexels } from './sunShadows.ts';

test('the shadow sliders scale from off to full (REQ-080)', () => {
  assert.equal(shadowDarkness(1), 0.25);
  assert.equal(shadowDarkness(0), 1, 'no shadow left at 0 %');
  assert.equal(shadowDarkness(0.5), 0.625);
  assert.equal(aoBrightness(3, 1), AO_LEVELS[3]);
  assert.equal(aoBrightness(3, 0), 1);
  assert.ok(Math.abs(aoBrightness(2, 0.5) - (1 + AO_LEVELS[2]) / 2) < 1e-9);
});

test('the shadow square follows the player in whole texels (REQ-080)', () => {
  const texel = (2 * SHADOW_RADIUS) / SHADOW_MAP_SIZE;
  for (const v of [0, 0.03, 12.34, -57.9]) {
    const s = snapToTexels(v);
    assert.ok(Math.abs(s - v) <= texel / 2 + 1e-9);
    assert.ok(Math.abs(s / texel - Math.round(s / texel)) < 1e-9);
  }
});
