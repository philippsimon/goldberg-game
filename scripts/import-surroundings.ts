/**
 * Import the surroundings of the Goldberg area (REQ-038) from downloaded
 * open data into maps/<name>/:
 * - heights.bin.gz: LGL DGM1 terrain heights on a 2 m grid
 *   (Datenlizenz Deutschland, © LGL, www.lgl-bw.de);
 * - features.json.gz: OpenStreetMap ground features incl. forests,
 *   fields and water (ODbL, © OpenStreetMap contributors);
 * - buildings.json.gz: LGL LoD2 building parts reduced to outline, roof
 *   surfaces of pitched roofs, use, building id,
 *   ground height and block height (© LGL, www.lgl-bw.de).
 * Features and buildings entirely inside the toy-brick area are left out.
 *
 * The raw downloads stay outside the repository. Usage:
 *   npx tsx scripts/import-surroundings.ts --osm <map.osm[,more.osm]> --dgm <dir with
 *     dgm1 zips> --lod2 <dir with LoD2 .gml> --lat <deg> --lon <deg>
 *     --half <metres> --inner <metres> [--name goldberg-surroundings]
 * The OSM file needs ways and multipolygons for highway, landuse, leisure,
 * natural, amenity=parking and place=square in the bounding box, e.g. from
 * an Overpass API query.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { latLonToUtm32 } from '../src/map/geo.ts';
import { encodeHeightGrid, type SurroundingsBuilding } from '../src/map/surroundings.ts';
import { parseLod2Buildings, parseOsmFeatures } from './area-sources.ts';

function arg(name: string, fallback?: string): string {
  const i = process.argv.indexOf(`--${name}`);
  const value = i >= 0 ? process.argv[i + 1] : fallback;
  if (value === undefined) throw new Error(`missing --${name}`);
  return value;
}

const STEP = 2;
const osmPath = arg('osm');
const dgmDir = arg('dgm');
const lod2Dir = arg('lod2');
const [E0, N0] = latLonToUtm32(Number(arg('lat')), Number(arg('lon')));
const half = Math.ceil(Number(arg('half')) / STEP) * STEP;
const inner = Number(arg('inner'));
const name = arg('name', 'goldberg-surroundings');

// --- Heights: samples every STEP metres at whole-metre offsets. ---
const n = half / STEP * 2 + 1;
const heights = new Float32Array(n * n).fill(Number.NaN);
const e0 = Math.round(E0) - half;
const n0 = Math.round(N0) - half;
for (const zip of readdirSync(dgmDir).filter((f) => f.endsWith('.zip'))) {
  const path = join(dgmDir, zip);
  const entries = execFileSync('unzip', ['-Z1', path], { encoding: 'utf8' })
    .split('\n')
    .filter((f) => f.endsWith('.xyz'));
  for (const entry of entries) {
    const text = execFileSync('unzip', ['-p', path, entry], {
      encoding: 'utf8',
      maxBuffer: 1 << 30,
    });
    let pos = 0;
    while (pos < text.length) {
      let end = text.indexOf('\n', pos);
      if (end < 0) end = text.length;
      const line = text.slice(pos, end);
      pos = end + 1;
      const a = line.indexOf(' ');
      if (a < 0) continue;
      const b = line.indexOf(' ', a + 1);
      // DGM1 values sit at cell centres (.5), like in import-area.ts.
      const di = Math.floor(Number(line.slice(0, a)) - e0 + 0.5);
      const dj = Math.floor(Number(line.slice(a + 1, b)) - n0 + 0.5);
      if (di < 0 || dj < 0 || di % STEP !== 0 || dj % STEP !== 0) continue;
      const i = di / STEP;
      const j = dj / STEP;
      if (i >= n || j >= n) continue;
      heights[j * n + i] = Number(line.slice(b + 1));
    }
  }
  console.log(`read ${zip}`);
}
const missing = heights.reduce((k, h) => k + (Number.isNaN(h) ? 1 : 0), 0);
if (missing > 0) throw new Error(`${missing} height samples missing; download more DGM tiles`);

// --- Features and buildings that reach outside the toy-brick area. ---
const relevant = (pts: Array<[number, number]>): boolean => {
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
  const inMap = x1 >= -half && x0 <= half && z1 >= -half && z0 <= half;
  const inInner = x0 > -inner && x1 < inner && z0 > -inner && z1 < inner;
  return inMap && !inInner;
};
// Several OSM files (comma-separated) may come from separate queries.
const features = osmPath
  .split(',')
  .flatMap((file) =>
    parseOsmFeatures(readFileSync(file, 'utf8'), E0, N0, relevant, { surroundings: true }),
  );
const r1 = (v: number) => Math.round(v * 10) / 10;
const buildings: SurroundingsBuilding[] = parseLod2Buildings(lod2Dir, E0, N0, relevant)
  .filter((b) => b.ridge > b.ground)
  .map((b) => ({
    g: r1(b.ground),
    // Pitched roofs become a block at the mean of eaves and ridge.
    h: r1((b.eaves + b.ridge) / 2 - b.ground),
    r: b.rings.map((ring) => ring.map(([x, z]) => [r1(x), r1(z)] as [number, number])),
    // Roof surfaces and use for Duplo slope roofs (REQ-041).
    ...(b.roofs?.length
      ? { p: b.roofs.map((poly) => poly.map(([x, z, h]) => [r1(x), r1(z), r1(h)] as [number, number, number])) }
      : {}),
    ...(b.use ? { u: b.use } : {}),
    // Building id without the part, which picks red or grey roofs.
    i: b.id.split('#')[0]!,
  }));

// --- Write. ---
const dir = `maps/${name}`;
mkdirSync(dir, { recursive: true });
writeFileSync(
  `${dir}/heights.bin.gz`,
  gzipSync(encodeHeightGrid({ samples: n, step: STEP, heights }), { level: 9 }),
);
const counts: Record<string, number> = {};
for (const f of features) counts[f.kind] = (counts[f.kind] ?? 0) + 1;
writeFileSync(
  `${dir}/features.json.gz`,
  gzipSync(
    `{"source":"OpenStreetMap, © OpenStreetMap contributors, ODbL 1.0","features":[\n${features
      .map((f) => JSON.stringify(f))
      .join(',\n')}\n]}\n`,
    { level: 9 },
  ),
);
writeFileSync(
  `${dir}/buildings.json.gz`,
  gzipSync(
    `{"source":"LGL Baden-Württemberg, 3D-Gebäudemodell LoD2, © LGL, www.lgl-bw.de","buildings":[\n${buildings
      .map((b) => JSON.stringify(b))
      .join(',\n')}\n]}\n`,
    { level: 9 },
  ),
);
console.log(
  `Wrote ${dir}: ${n}x${n} heights (${STEP} m), ${buildings.length} building parts, ` +
    `features ${JSON.stringify(counts)}`,
);
