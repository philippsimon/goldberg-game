import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sourceFiles } from './source-files.ts';

test('the map compiler depends on its code, not on the rest of the game (REQ-104)', () => {
  const files = sourceFiles('scripts/build-map.ts');
  for (const f of ['scripts/build-map.ts', 'src/map/area.ts', 'src/map/surroundings.ts', 'src/map/vegetation.ts', 'src/map/waterTower.ts']) {
    assert.ok(files.includes(f), f);
  }
  for (const f of ['src/main.ts', 'src/map/blasting.ts', 'src/map/felling.ts']) assert.ok(!files.includes(f), f);
});
