/**
 * Import the real Goldberg area (REQ-036) from downloaded open data into
 * the map sources under maps/<name>/:
 * - heights.bin.gz: LGL DGM1 terrain heights on a 1 m grid around the
 *   centre (Datenlizenz Deutschland, © LGL, www.lgl-bw.de);
 * - features.json: ground features from OpenStreetMap (ODbL,
 *   © OpenStreetMap contributors) in metres relative to the centre;
 * - buildings.json (with --lod2): building parts from the LGL 3D building
 *   model LoD2 (Datenlizenz Deutschland, © LGL, www.lgl-bw.de): ground
 *   outline, ground and roof heights, roof type, roof surfaces of pitched
 *   roofs and building use (REQ-041).
 *
 * The raw downloads stay outside the repository. Usage:
 *   npx tsx scripts/import-area.ts --osm <map.osm> --dgm <dir with .xyz>
 *     --lat <deg> --lon <deg> [--half 300] [--name goldberg-area]
 *     [--lod2 <dir with LoD2 .gml>] [--region maps/<name>/region.bin.gz]
 * Several OSM files may be given comma-separated. With --region (REQ-047,
 * from scripts/import-region.ts) only data near the toy-brick region is
 * kept: heights elsewhere become one flat value, and features and
 * buildings away from it are left out, which keeps the files small.
 * Get the OSM file from https://api.openstreetmap.org/api/0.6/map?bbox=...
 * and the DGM1 tiles (dgm1_32_<E>_<N>_2_bw.zip, unzipped) from
 * https://opengeodata.lgl-bw.de/.
 */

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { type AreaBuilding, encodeHeights } from '../src/map/area.ts';
import { latLonToUtm32 } from '../src/map/geo.ts';
import { parseLod2Buildings, parseOsmFeatures, regionTest } from './area-sources.ts';

function arg(name: string, fallback?: string): string {
  const i = process.argv.indexOf(`--${name}`);
  const value = i >= 0 ? process.argv[i + 1] : fallback;
  if (value === undefined) throw new Error(`missing --${name}`);
  return value;
}

const osmPath = arg('osm');
const dgmDir = arg('dgm');
const lat = Number(arg('lat'));
const lon = Number(arg('lon'));
const half = Number(arg('half', '300'));
const name = arg('name', 'goldberg-area');
const lod2Dir = process.argv.includes('--lod2') ? arg('lod2') : null;
const regionPath = process.argv.includes('--region') ? arg('region') : null;
/** Margin around the toy-brick region that keeps data, metres. */
const REGION_MARGIN = 40;
const nearRegion = regionPath ? regionTest(regionPath, REGION_MARGIN) : () => true;
const [E0, N0] = latLonToUtm32(lat, lon);
const MARGIN = 15;

// --- Heights: 1 m samples at whole-metre offsets -half..half. ---
const n = 2 * half + 1;
const heights = new Float32Array(n * n).fill(Number.NaN);
const e0 = Math.round(E0) - half;
const n0 = Math.round(N0) - half;
const files = readdirSync(dgmDir, { recursive: true, encoding: 'utf8' }).filter((f) =>
  f.endsWith('.xyz'),
);
for (const file of files) {
  for (const line of readFileSync(join(dgmDir, file), 'utf8').split('\n')) {
    if (!line) continue;
    const [xs, ys, zs] = line.split(/\s+/);
    // DGM1 values sit at cell centres (.5); sample i covers [e0+i-0.5, e0+i+0.5).
    const i = Math.floor(Number(xs) - e0 + 0.5);
    const j = Math.floor(Number(ys) - n0 + 0.5);
    if (i < 0 || j < 0 || i >= n || j >= n) continue;
    heights[j * n + i] = Number(zs);
  }
}
// Away from the toy-brick region the heights are never built: one flat
// value there compresses to almost nothing.
if (regionPath) {
  let low = Infinity;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if (nearRegion(i - half, j - half)) low = Math.min(low, heights[j * n + i]!);
    }
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) if (!nearRegion(i - half, j - half)) heights[j * n + i] = low;
  }
}
if (heights.some((h) => Number.isNaN(h))) {
  throw new Error(`height samples missing; download more DGM tiles`);
}

// --- OpenStreetMap ground features and LoD2 building parts. ---
const near = (pts: Array<[number, number]>): boolean => {
  const lim = half + MARGIN;
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const [x, z] of pts) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  return x1 >= -lim && x0 <= lim && z1 >= -lim && z0 <= lim;
};

const nearAndInRegion = (pts: Array<[number, number]>): boolean =>
  near(pts) && pts.some(([x, z]) => nearRegion(x, z));
// Overlapping extracts hold the same ways: keep each feature once.
const seen = new Set<string>();
const features = osmPath
  .split(',')
  .flatMap((file) => parseOsmFeatures(readFileSync(file, 'utf8'), E0, N0, nearAndInRegion))
  .filter((f) => {
    const key = JSON.stringify(f);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
const buildings: AreaBuilding[] = lod2Dir ? parseLod2Buildings(lod2Dir, E0, N0, nearAndInRegion) : [];

// --- Write. ---
const dir = `maps/${name}`;
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/heights.bin.gz`, gzipSync(encodeHeights(heights, n), { level: 9 }));
const counts: Record<string, number> = {};
for (const f of features) counts[f.kind] = (counts[f.kind] ?? 0) + 1;
// One feature per line keeps re-imports reviewable as diffs.
const header = {
  source: 'OpenStreetMap, © OpenStreetMap contributors, ODbL 1.0',
  halfSize: half,
};
writeFileSync(
  `${dir}/features.json`,
  `${JSON.stringify(header).slice(0, -1)},"features":[\n${features
    .map((f) => JSON.stringify(f))
    .join(',\n')}\n]}\n`,
);
if (lod2Dir) {
  writeFileSync(
    `${dir}/buildings.json`,
    `{"source":"LGL Baden-Württemberg, 3D-Gebäudemodell LoD2, © LGL, www.lgl-bw.de","buildings":[\n${buildings
      .map((b) => JSON.stringify(b))
      .join(',\n')}\n]}\n`,
  );
  console.log(`Wrote ${dir}/buildings.json: ${buildings.length} building parts`);
}
console.log(`Wrote ${dir}: ${n}x${n} heights, features ${JSON.stringify(counts)}`);
