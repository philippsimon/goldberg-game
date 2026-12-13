import assert from 'node:assert/strict';
import { test } from 'node:test';

import { TOWER } from '../map/waterTower.ts';
import { towerParts } from './towerModel.ts';

test('the far model has a narrow shaft under a wider tank, up to the antenna (REQ-079)', () => {
  const parts = towerParts();
  const shaft = parts[0]!;
  const tank = parts.find((p) => p.colour === 'panel')!;
  assert.equal(shaft.from, 0);
  assert.equal(shaft.to, TOWER.shaftTop);
  assert.ok(tank.bottom > 1.8 * shaft.top, 'the tank is about twice as wide');
  assert.ok(parts.some((p) => p.colour === 'glass' && p.from > tank.to));
  assert.ok(Math.max(...parts.map((p) => p.to)) > TOWER.roof + 10);
  // The terrace between railing and roof stays open apart from the stairs.
  const open = parts.filter((p) => p.from < TOWER.roof && p.to > TOWER.terrace + 1);
  assert.deepEqual(open.map((p) => p.top), [7.5]);
});
