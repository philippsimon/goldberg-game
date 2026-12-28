import assert from 'node:assert/strict';
import { test } from 'node:test';

import { VEHICLE_KINDS, VEHICLES } from '../vehicles.ts';
import { buildVehicle } from './vehicleModels.ts';

test('every vehicle keeps to its size and stands on the ground (REQ-094, REQ-098)', () => {
  for (const kind of VEHICLE_KINDS) {
    const { body, legs } = buildVehicle(kind, [200, 30, 30]);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    let triangles = 0;
    for (const { mesh, x, y, z } of [{ mesh: body, x: 0, y: 0, z: 0 }, ...legs]) {
      const { positions, normals, colors, indices } = mesh;
      assert.equal(positions.length, normals.length);
      assert.equal(colors.length / 4, positions.length / 3);
      assert.ok(indices.every((i) => i < positions.length / 3));
      triangles += indices.length / 3;
      positions.forEach((v, i) => {
        const at = v + [x, y, z][i % 3]!;
        min[i % 3] = Math.min(min[i % 3]!, at);
        max[i % 3] = Math.max(max[i % 3]!, at);
      });
    }
    const { length, width, height, animal } = VEHICLES[kind];
    assert.ok(max[0]! - min[0]! <= width + 0.3, `${kind}: width ${max[0]! - min[0]!}`);
    // Heads and tails of animals reach out a bit.
    assert.ok(max[2]! - min[2]! <= length + (animal ? 1 : 0.2), `${kind}: length ${max[2]! - min[2]!}`);
    assert.ok(Math.abs(min[1]!) < 0.02, `${kind}: stands at ${min[1]}`);
    assert.ok(max[1]! <= height + 2.2, `${kind}: height ${max[1]}`);
    // Cheap enough for many of them on a tablet.
    assert.ok(triangles < 2500, `${kind}: ${triangles} triangles`);
  }
});
