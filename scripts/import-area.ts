/**
 * Import the real Goldberg area (REQ-036) from downloaded open data into
 * the map sources under maps/<name>/:
 * - heights.bin.gz: LGL DGM1 terrain heights on a 1 m grid around the
 *   centre (Datenlizenz Deutschland, © LGL, www.lgl-bw.de);
 * - features.json: ground features from OpenStreetMap (ODbL,
 *   © OpenStreetMap contributors) in metres relative to the centre;
 * - buildings.json (with --lod2): building parts from the LGL 3D building
 *   model LoD2 (Datenlizenz Deutschland, © LGL, www.lgl-bw.de): ground
 *   outline, ground and roof heights, roof type.
 *
 * The raw downloads stay outside the repository. Usage:
 *   npx tsx scripts/import-area.ts --osm <map.osm> --dgm <dir with .xyz>
 *     --lat <deg> --lon <deg> [--half 300] [--name goldberg-area]
 *     [--lod2 <dir with LoD2 .gml>]
 * Get the OSM file from https://api.openstreetmap.org/api/0.6/map?bbox=...
 * and the DGM1 tiles (dgm1_32_<E>_<N>_2_bw.zip, unzipped) from
 * https://opengeodata.lgl-bw.de/.
 */

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import {
  type AreaBuilding,
  type AreaFeature,
  encodeHeights,
  type FeatureKind,
} from '../src/map/area.ts';
import { latLonToUtm32 } from '../src/map/geo.ts';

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
const missing = heights.reduce((k, h) => k + (Number.isNaN(h) ? 1 : 0), 0);
if (missing > 0) throw new Error(`${missing} height samples missing; download more DGM tiles`);

// --- OpenStreetMap ground features. ---
const xml = readFileSync(osmPath, 'utf8');
const nodes = new Map<string, [number, number]>();
for (const m of xml.matchAll(/<node id="(\d+)"[^>]*?lat="([\d.-]+)" lon="([\d.-]+)"/g)) {
  const [e, nn] = latLonToUtm32(Number(m[2]), Number(m[3]));
  nodes.set(m[1]!, [Math.round((e - E0) * 10) / 10, Math.round((nn - N0) * 10) / 10]);
}
const tagsOf = (body: string): Record<string, string> => {
  const tags: Record<string, string> = {};
  for (const t of body.matchAll(/<tag k="([^"]+)" v="([^"]*)"/g)) tags[t[1]!] = t[2]!;
  return tags;
};
interface Way {
  refs: string[];
  tags: Record<string, string>;
}
const ways = new Map<string, Way>();
for (const m of xml.matchAll(/<way id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g)) {
  const body = m[2]!;
  ways.set(m[1]!, {
    refs: [...body.matchAll(/<nd ref="(\d+)"/g)].map((r) => r[1]!),
    tags: tagsOf(body),
  });
}

const ROAD_WIDTH: Record<string, number> = {
  primary: 8,
  secondary: 7,
  tertiary: 6.5,
  residential: 5.5,
  living_street: 5,
  unclassified: 5,
  service: 3.5,
};
const PATH_WIDTH: Record<string, number> = {
  pedestrian: 4,
  track: 3,
  footway: 2,
  path: 1.8,
  cycleway: 2,
  steps: 2,
  bridleway: 2,
};

/** Ground kind of an area, or null if it is not imported in step 1. */
function areaKind(tags: Record<string, string>): FeatureKind | null {
  if (tags.building || tags['building:part']) return 'building';
  if (tags.natural === 'sand' || tags.playground === 'sandpit' || tags.leisure === 'sandpit') {
    return 'sand';
  }
  if (tags.leisure === 'playground') return tags.surface === 'sand' ? 'sand' : 'playground';
  if (tags.leisure === 'track') return 'sport';
  if (tags.leisure === 'pitch') {
    return ['tartan', 'clay', 'asphalt', 'concrete', 'acrylic'].includes(tags.surface ?? '')
      ? 'sport'
      : 'grass';
  }
  if (
    tags.amenity === 'parking' ||
    tags.landuse === 'garages' ||
    tags.place === 'square' ||
    (tags.highway && tags.area === 'yes') ||
    tags['area:highway']
  ) {
    return 'paved';
  }
  if (
    ['grass', 'meadow', 'village_green', 'recreation_ground', 'allotments', 'flowerbed', 'forest'].includes(
      tags.landuse ?? '',
    ) ||
    ['park', 'garden'].includes(tags.leisure ?? '') ||
    ['scrub', 'wood', 'heath', 'grassland'].includes(tags.natural ?? '')
  ) {
    return 'grass';
  }
  return null;
}

const coords = (refs: string[]): Array<[number, number]> =>
  refs.map((r) => nodes.get(r)).filter((p): p is [number, number] => p !== undefined);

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

const features: AreaFeature[] = [];
for (const way of ways.values()) {
  const t = way.tags;
  const pts = coords(way.refs);
  if (pts.length < 2 || !near(pts)) continue;
  const closed = way.refs[0] === way.refs[way.refs.length - 1];
  const kind = closed ? areaKind(t) : null;
  if (kind) {
    features.push({ kind, rings: [pts] });
    continue;
  }
  if (!t.highway || t.tunnel === 'yes' || t.area === 'yes') continue;
  const width = Number.parseFloat(t.width ?? '');
  if (t.highway in ROAD_WIDTH) {
    features.push({ kind: 'street', width: width > 0 ? width : ROAD_WIDTH[t.highway]!, line: pts });
  } else if (t.highway in PATH_WIDTH) {
    features.push({ kind: 'path', width: width > 0 ? width : PATH_WIDTH[t.highway]!, line: pts });
  }
}

/** Join member ways into closed rings (multipolygon assembly). */
function assemble(parts: string[][]): string[][] {
  const rings: string[][] = [];
  const open = parts.map((p) => [...p]);
  while (open.length > 0) {
    let ring = open.shift()!;
    let grown = true;
    while (ring[0] !== ring[ring.length - 1] && grown) {
      grown = false;
      for (let k = 0; k < open.length; k++) {
        const p = open[k]!;
        const last = ring[ring.length - 1];
        if (p[0] === last) ring = ring.concat(p.slice(1));
        else if (p[p.length - 1] === last) ring = ring.concat([...p].reverse().slice(1));
        else continue;
        open.splice(k, 1);
        grown = true;
        break;
      }
    }
    if (ring[0] === ring[ring.length - 1]) rings.push(ring);
  }
  return rings;
}

for (const m of xml.matchAll(/<relation id="(\d+)"[^>]*>([\s\S]*?)<\/relation>/g)) {
  const body = m[2]!;
  const tags = tagsOf(body);
  if (tags.type !== 'multipolygon') continue;
  const kind = areaKind(tags);
  if (!kind) continue;
  const members = [...body.matchAll(/<member type="way" ref="(\d+)" role="([^"]*)"/g)]
    .map((r) => ways.get(r[1]!)?.refs)
    .filter((r): r is string[] => r !== undefined);
  const rings = assemble(members).map(coords).filter((r) => r.length >= 4);
  if (rings.length > 0 && rings.some(near)) features.push({ kind, rings });
}

// --- LGL LoD2 building parts (CityGML, ETRS89 / UTM 32 like the DGM). ---
const buildings: AreaBuilding[] = [];
if (lod2Dir) {
  const round = (v: number) => Math.round(v * 100) / 100;
  const gmls = readdirSync(lod2Dir, { recursive: true, encoding: 'utf8' }).filter((f) =>
    f.toLowerCase().endsWith('.gml'),
  );
  for (const file of gmls) {
    const gml = readFileSync(join(lod2Dir, file), 'utf8');
    for (const m of gml.matchAll(
      /<bldg:Building gml:id="([^"]+)">([\s\S]*?)<\/bldg:Building>\s*<\/core:cityObjectMember>/g,
    )) {
      // The building itself, then each BuildingPart, carries its own data.
      m[2]!.split('<bldg:BuildingPart ').forEach((part, k) => {
        const grounds = [
          ...part.matchAll(/<bldg:GroundSurface[\s\S]*?<gml:posList[^>]*>([^<]+)</g),
        ].map((g) => g[1]!.trim().split(/\s+/).map(Number));
        if (grounds.length === 0) return;
        const roofZ = [
          ...part.matchAll(/<bldg:RoofSurface[\s\S]*?<gml:posList[^>]*>([^<]+)</g),
        ].flatMap((g) => g[1]!.trim().split(/\s+/).map(Number).filter((_, i) => i % 3 === 2));
        if (roofZ.length === 0) return;
        const rings = grounds.map((v) => {
          const ring: Array<[number, number]> = [];
          for (let i = 0; i + 2 < v.length; i += 3) {
            ring.push([round(v[i]! - E0), round(v[i + 1]! - N0)]);
          }
          return ring;
        });
        const zs = grounds.flatMap((v) => v.filter((_, i) => i % 3 === 2));
        if (!near(rings.flat())) return;
        const roof = /<bldg:roofType[^>]*>(\d+)</.exec(part)?.[1] ?? '1000';
        buildings.push({
          id: k === 0 ? m[1]! : `${m[1]!}#${k}`,
          ground: round(Math.min(...zs)),
          eaves: round(Math.min(...roofZ)),
          ridge: round(Math.max(...roofZ)),
          roof: Number(roof),
          rings,
        });
      });
    }
  }
}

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
