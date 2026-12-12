/**
 * Derive ground types and tree points (REQ-045) from LGL aerial photos
 * DOP20 RGBI (Datenlizenz Deutschland, © LGL, www.lgl-bw.de) for the area
 * of `maps/<name>/heights.bin.gz`:
 * - maps/<name>/ground.bin.gz: one class per 1 m cell (src/map/ground.ts);
 * - maps/<name>/trees.json: tree and bush points [east, north] in metres.
 *
 * The photos stay outside the repository. Get the 2 km tiles
 * dop20rgbi_32_<E>_<N>_2_bw.zip from https://opengeodata.lgl-bw.de/ and
 * unzip the 1 km .tif files (uncompressed, 5000 x 5000 RGBI) into one
 * folder. Usage:
 *   npx tsx scripts/import-ground.ts --dop <dir with .tif> --lat <deg>
 *     --lon <deg> [--half 300] [--name goldberg-area]
 */

import { openSync, readdirSync, readSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { latLonToUtm32 } from '../src/map/geo.ts';
import { classifyGround, encodeGround, PHOTO_PX, placeBushes, placeTrees } from '../src/map/ground.ts';

function arg(name: string, fallback?: string): string {
  const i = process.argv.indexOf(`--${name}`);
  const value = i >= 0 ? process.argv[i + 1] : fallback;
  if (value === undefined) throw new Error(`missing --${name}`);
  return value;
}

const dopDir = arg('dop');
const [E0, N0] = latLonToUtm32(Number(arg('lat')), Number(arg('lon')));
const half = Number(arg('half', '300'));
const name = arg('name', 'goldberg-area');
const TILE = 5000;

/** Offset of the pixel data of an uncompressed, contiguous RGBI TIFF. */
function pixelOffset(fd: number): number {
  const head = Buffer.alloc(8);
  readSync(fd, head, 0, 8, 0);
  if (head.toString('latin1', 0, 2) !== 'II') throw new Error('expected a little-endian TIFF');
  const ifd = head.readUInt32LE(4);
  const countBuf = Buffer.alloc(2);
  readSync(fd, countBuf, 0, 2, ifd);
  const count = countBuf.readUInt16LE(0);
  const entries = Buffer.alloc(count * 12);
  readSync(fd, entries, 0, entries.length, ifd + 2);
  const tags = new Map<number, { type: number; n: number; value: number }>();
  for (let k = 0; k < count; k++) {
    const e = entries.subarray(k * 12, k * 12 + 12);
    const type = e.readUInt16LE(2);
    tags.set(e.readUInt16LE(0), { type, n: e.readUInt32LE(4), value: type === 3 ? e.readUInt16LE(8) : e.readUInt32LE(8) });
  }
  if (tags.get(259)?.value !== 1) throw new Error('expected an uncompressed TIFF');
  if (tags.get(277)?.value !== 4) throw new Error('expected 4 bands (RGBI)');
  const offsets = tags.get(273)!;
  if (offsets.n === 1) return offsets.value;
  const first = Buffer.alloc(4);
  readSync(fd, first, 0, 4, offsets.value);
  return first.readUInt32LE(0);
}

// Photo mosaic at 20 cm over the 1 m cells -half..half, row 0 in the south.
const s = 2 * half + 1;
const w = s * PHOTO_PX;
const pixels = new Uint8Array(w * w * 4);
const e0 = Math.round(E0) - half - 0.5;
const n0 = Math.round(N0) - half - 0.5;
for (const file of readdirSync(dopDir).filter((f) => f.endsWith('.tif'))) {
  const m = /_32_(\d+)_(\d+)_1_/.exec(file);
  if (!m) continue;
  const ke = Number(m[1]) * 1000;
  const kn = Number(m[2]) * 1000;
  const fd = openSync(join(dopDir, file), 'r');
  const offset = pixelOffset(fd);
  const row = Buffer.alloc(TILE * 4);
  for (let y = 0; y < w; y++) {
    // Mosaic row y (from the south) lies in tile row r (from the north).
    const r = Math.round((kn + 1000 - (n0 + (y + 0.5) / PHOTO_PX)) * PHOTO_PX - 0.5);
    if (r < 0 || r >= TILE) continue;
    readSync(fd, row, 0, row.length, offset + r * TILE * 4);
    for (let x = 0; x < w; x++) {
      const c = Math.round((e0 + (x + 0.5) / PHOTO_PX - ke) * PHOTO_PX - 0.5);
      if (c < 0 || c >= TILE) continue;
      pixels.set(row.subarray(c * 4, c * 4 + 4), (y * w + x) * 4);
    }
  }
}
let empty = 0;
for (let k = 3; k < pixels.length; k += 4) if (pixels[k - 3] === 0 && pixels[k] === 0) empty++;
if (empty > pixels.length / 4 / 100) throw new Error(`photo tiles cover too little of the area (${empty} empty pixels)`);

const classes = classifyGround(pixels, s);
const trees = placeTrees(classes, s);
const bushes = placeBushes(classes, s, trees);
writeFileSync(`maps/${name}/ground.bin.gz`, gzipSync(encodeGround(classes, s), { level: 9 }));
writeFileSync(`maps/${name}/trees.json`, `${JSON.stringify({ trees, bushes })}\n`);
const counts = new Array(6).fill(0);
for (const c of classes) counts[c]++;
console.log(`ground classes ${counts.join(' ')}, ${trees.length} trees, ${bushes.length} bushes`);
