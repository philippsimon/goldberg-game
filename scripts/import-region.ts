/**
 * Import the toy-brick region (REQ-047): the land enclosed by named
 * OpenStreetMap roads (ODbL, © OpenStreetMap contributors), such as the
 * Goldberg between the A81, Böblinger Straße, Neckarstraße and
 * Mahdentalstraße. The roads are drawn on a raster around the centre,
 * open road ends are joined to the nearest other boundary road within
 * `--join` metres, and the enclosed area is flood-filled from the centre.
 * Writes maps/<name>/region.bin.gz.
 *
 * Usage:
 *   npx tsx scripts/import-region.ts --osm <map.osm[,more.osm]>
 *     --lat <deg> --lon <deg> --half <m> --roads "A 81;Böblinger Straße"
 *     [--step 2] [--join 300] [--name goldberg-area] [--png <file.ppm>]
 * A road is matched by its name or its ref.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

import { encodeRegion } from '../src/map/area.ts';
import { latLonToUtm32 } from '../src/map/geo.ts';

function arg(name: string, fallback?: string): string {
  const i = process.argv.indexOf(`--${name}`);
  const value = i >= 0 ? process.argv[i + 1] : fallback;
  if (value === undefined) throw new Error(`missing --${name}`);
  return value;
}

const osmPaths = arg('osm').split(',');
const [E0, N0] = latLonToUtm32(Number(arg('lat')), Number(arg('lon')));
const half = Number(arg('half'));
const step = Number(arg('step', '2'));
const join = Number(arg('join', '300'));
const name = arg('name', 'goldberg-area');
const roads = new Set(arg('roads').split(';'));
const ppm = process.argv.includes('--png') ? arg('png') : null;

type Point = [number, number];
/** Boundary road polylines in metres [east, north], per road name. */
const lines: Array<{ road: string; pts: Point[] }> = [];
for (const file of osmPaths) {
  const xml = readFileSync(file, 'utf8');
  const nodes = new Map<string, Point>();
  for (const m of xml.matchAll(/<node id="(\d+)"[^>]*?lat="([\d.-]+)" lon="([\d.-]+)"/g)) {
    const [e, n] = latLonToUtm32(Number(m[2]), Number(m[3]));
    nodes.set(m[1]!, [e - E0, n - N0]);
  }
  for (const m of xml.matchAll(/<way id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g)) {
    const body = m[2]!;
    const tags: Record<string, string> = {};
    for (const t of body.matchAll(/<tag k="([^"]+)" v="([^"]*)"/g)) tags[t[1]!] = t[2]!;
    if (!tags.highway) continue;
    const refs = (tags.ref ?? '').split(';').map((r) => r.trim());
    const road = [tags.name ?? '', ...refs].find((r) => roads.has(r));
    if (!road) continue;
    const pts = [...body.matchAll(/<nd ref="(\d+)"/g)]
      .map((r) => nodes.get(r[1]!))
      .filter((p): p is Point => p !== undefined);
    if (pts.length > 1) lines.push({ road, pts });
  }
}
for (const road of roads) {
  if (!lines.some((l) => l.road === road)) throw new Error(`road not found: ${road}`);
}

// Open ends (not shared with another way) join the nearest point of
// another boundary road, which closes small gaps between the roads.
const key = ([x, z]: Point) => `${x.toFixed(2)},${z.toFixed(2)}`;
const ends = new Map<string, number>();
for (const l of lines) {
  for (const p of [l.pts[0]!, l.pts[l.pts.length - 1]!]) ends.set(key(p), (ends.get(key(p)) ?? 0) + 1);
}
const nearestOn = (p: Point, road: string): { q: Point; d: number } => {
  let best = { q: p, d: Infinity };
  for (const l of lines) {
    if (l.road === road) continue;
    for (let k = 0; k + 1 < l.pts.length; k++) {
      const [ax, az] = l.pts[k]!;
      const [bx, bz] = l.pts[k + 1]!;
      const dx = bx - ax;
      const dz = bz - az;
      const t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / (dx * dx + dz * dz || 1)));
      const q: Point = [ax + t * dx, az + t * dz];
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d < best.d) best = { q, d };
    }
  }
  return best;
};
const joins: Point[][] = [];
for (const l of lines) {
  for (const p of [l.pts[0]!, l.pts[l.pts.length - 1]!]) {
    if (ends.get(key(p))! > 1) continue;
    const { q, d } = nearestOn(p, l.road);
    if (d > 0 && d <= join) joins.push([p, q]);
  }
}

// --- Raster: roads are walls, then flood fill from the centre. ---
const n = Math.round((2 * half) / step) + 1;
const cells = new Uint8Array(n * n); // 0 open, 1 road, 2 region
const cell = (x: number) => Math.round((x + half) / step);
const draw = (pts: Point[]) => {
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, az] = pts[k]!;
    const [bx, bz] = pts[k + 1]!;
    const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / (step / 4)) + 1;
    for (let s = 0; s <= steps; s++) {
      const i = cell(ax + ((bx - ax) * s) / steps);
      const j = cell(az + ((bz - az) * s) / steps);
      // Two cells thick, so the fill cannot slip through diagonally.
      for (let dj = 0; dj <= 1; dj++) {
        for (let di = 0; di <= 1; di++) {
          if (i + di >= 0 && j + dj >= 0 && i + di < n && j + dj < n) cells[(j + dj) * n + i + di] = 1;
        }
      }
    }
  }
};
for (const l of lines) draw(l.pts);
for (const j of joins) draw(j);
const start = cell(0) * n + cell(0);
if (cells[start]) throw new Error('the centre lies on a boundary road');
const stack = [start];
cells[start] = 2;
let area = 0;
let leaked = false;
while (stack.length > 0) {
  const c = stack.pop()!;
  area++;
  const i = c % n;
  const j = (c - i) / n;
  if (i === 0 || j === 0 || i === n - 1 || j === n - 1) {
    leaked = true;
    continue;
  }
  for (const d of [c - 1, c + 1, c - n, c + n]) {
    if (cells[d] === 0) {
      cells[d] = 2;
      stack.push(d);
    }
  }
}
// The boundary roads belong to the region too.
const region = new Uint8Array(n * n);
for (let c = 0; c < cells.length; c++) {
  if (cells[c] === 2) region[c] = 1;
  else if (cells[c] === 1) {
    const i = c % n;
    const touches = [c - 1, c + 1, c - n, c + n].some(
      (d) => d >= 0 && d < cells.length && Math.abs((d % n) - i) <= 1 && cells[d] === 2,
    );
    if (touches) region[c] = 1;
  }
}
let x0 = Infinity;
let x1 = -Infinity;
let z0 = Infinity;
let z1 = -Infinity;
for (let c = 0; c < region.length; c++) {
  if (!region[c]) continue;
  const x = (c % n) * step - half;
  const z = Math.floor(c / n) * step - half;
  x0 = Math.min(x0, x);
  x1 = Math.max(x1, x);
  z0 = Math.min(z0, z);
  z1 = Math.max(z1, z);
}

if (leaked) {
  writePicture();
  throw new Error('the region is not closed: the fill reached the raster edge');
}
const dir = `maps/${name}`;
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/region.bin.gz`, gzipSync(encodeRegion({ samples: n, step, cells: region }), { level: 9 }));
console.log(
  `Region: ${((area * step * step) / 1e6).toFixed(2)} km², east ${x0}..${x1} m, ` +
    `north ${z0}..${z1} m, ${lines.length} road ways, ${joins.length} joins -> ${dir}/region.bin.gz`,
);
writePicture();

function writePicture(): void {
  if (!ppm) return;
  // A small picture for review: region green, roads black, north up.
  const out = Buffer.alloc(n * n * 3, 255);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const c = j * n + i;
      const o = ((n - 1 - j) * n + i) * 3;
      if (cells[c] === 1) out.fill(0, o, o + 3);
      else if (cells[c] === 2) out.set([120, 200, 120], o);
    }
  }
  writeFileSync(ppm, Buffer.concat([Buffer.from(`P6\n${n} ${n}\n255\n`), out]));
}
