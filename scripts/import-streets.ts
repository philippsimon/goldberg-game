/**
 * Street names for the real Goldberg area (REQ-072): the centre lines,
 * widths and names of named streets and paths from OpenStreetMap, near
 * the toy-brick region, written to maps/<name>/streets.json. The game
 * shows the name while the player walks on such a street.
 *
 * The raw downloads stay outside the repository. Usage:
 *   npx tsx scripts/import-streets.ts --osm <a.osm>,<b.osm> --lat <deg>
 *     --lon <deg> [--half 1980] [--region maps/<name>/region.bin.gz]
 *     [--name goldberg-area]
 */

import { readFileSync, writeFileSync } from 'node:fs';

import { latLonToUtm32 } from '../src/map/geo.ts';
import { parseOsmFeatures, regionTest } from './area-sources.ts';

function arg(name: string, fallback?: string): string {
  const i = process.argv.indexOf(`--${name}`);
  const value = i >= 0 ? process.argv[i + 1] : fallback;
  if (value === undefined) throw new Error(`missing --${name}`);
  return value;
}

const half = Number(arg('half', '1980'));
const name = arg('name', 'goldberg-area');
const regionPath = process.argv.includes('--region') ? arg('region') : null;
const nearRegion = regionPath ? regionTest(regionPath, 40) : () => true;
const [E0, N0] = latLonToUtm32(Number(arg('lat')), Number(arg('lon')));
const near = (pts: Array<[number, number]>): boolean =>
  pts.some(([x, z]) => Math.abs(x) <= half && Math.abs(z) <= half && nearRegion(x, z));

const seen = new Set<string>();
const streets = arg('osm')
  .split(',')
  .flatMap((file) => parseOsmFeatures(readFileSync(file, 'utf8'), E0, N0, near, { names: true }))
  .filter((f) => (f.kind === 'street' || f.kind === 'path') && f.name && f.line && f.width)
  .map((f) => ({ name: f.name!, width: f.width!, line: f.line! }))
  .filter((s) => {
    const key = JSON.stringify(s);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
const header = { source: 'OpenStreetMap, © OpenStreetMap contributors, ODbL 1.0' };
writeFileSync(
  `maps/${name}/streets.json`,
  `${JSON.stringify(header).slice(0, -1)},"streets":[\n${streets.map((s) => JSON.stringify(s)).join(',\n')}\n]}\n`,
);
console.log(`maps/${name}/streets.json: ${streets.length} named streets and paths`);
