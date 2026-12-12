import assert from 'node:assert/strict';
import test from 'node:test';

import { latLonToUtm32 } from '../src/map/geo.ts';
import { offsetLine, parseOsmFeatures } from './area-sources.ts';

/** A tiny synthetic OSM extract around a fictional point. */
function osm(body: string): string {
  return `<?xml version="1.0"?><osm version="0.6">
 <node id="1" lat="48.70000" lon="9.01000"/>
 <node id="2" lat="48.70000" lon="9.01200"/>
 <node id="3" lat="48.70100" lon="9.01200"/>
 <node id="4" lat="48.70100" lon="9.01000"/>
 <node id="5" lat="48.70050" lon="9.01100"><tag k="natural" v="tree"/><tag k="leaf_type" v="needleleaved"/></node>
 ${body}
</osm>`;
}

const [E0, N0] = latLonToUtm32(48.7, 9.01);
const all = () => true;

test('railways become a gravel bed and two rails (REQ-039)', () => {
  const features = parseOsmFeatures(
    osm('<way id="10"><nd ref="1"/><nd ref="2"/><tag k="railway" v="rail"/></way>'),
    E0,
    N0,
    all,
  );
  const bed = features.find((f) => f.kind === 'railbed');
  const rails = features.filter((f) => f.kind === 'rail');
  assert.equal(bed?.width, 3.2);
  assert.equal(rails.length, 2);
  // The track runs east; the rails lie 1.5 m apart, either side of it.
  const north = rails.map((r) => r.line![0]![1] - bed!.line![0]![1]).sort((a, b) => a - b);
  assert.ok(Math.abs(north[0]! + 0.75) < 0.02 && Math.abs(north[1]! - 0.75) < 0.02, `${north}`);
});

test('ground types, single trees and conifers are read (REQ-039)', () => {
  const ring = '<nd ref="1"/><nd ref="2"/><nd ref="3"/><nd ref="4"/><nd ref="1"/>';
  const kinds = (tags: string) =>
    parseOsmFeatures(osm(`<way id="11">${ring}${tags}</way>`), E0, N0, all).map((f) => f.kind);
  assert.deepEqual(kinds('<tag k="landuse" v="meadow"/>'), ['meadow', 'tree']);
  assert.deepEqual(kinds('<tag k="landuse" v="allotments"/>'), ['allotments', 'tree']);
  assert.deepEqual(kinds('<tag k="landuse" v="flowerbed"/>'), ['flowerbed', 'tree']);
  assert.deepEqual(kinds('<tag k="landuse" v="construction"/>'), ['construction', 'tree']);
  assert.deepEqual(kinds('<tag k="natural" v="scrub"/>'), ['scrub', 'tree']);
  const tree = parseOsmFeatures(osm(''), E0, N0, all)[0]!;
  assert.equal(tree.kind, 'tree');
  assert.equal(tree.conifer, true);
  assert.equal(tree.line?.length, 1);
});

test('offset lines keep their distance at bends', () => {
  const line = offsetLine(
    [
      [0, 0],
      [10, 0],
      [10, 10],
    ],
    1,
  );
  assert.deepEqual(line[0], [0, 1]);
  assert.deepEqual(line[1], [9, 1]);
  assert.deepEqual(line[2], [9, 10]);
});
