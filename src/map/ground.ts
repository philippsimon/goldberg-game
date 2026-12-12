/**
 * Ground types and tree positions from LGL aerial photos (DOP20 RGBI,
 * Datenlizenz Deutschland, © LGL, www.lgl-bw.de), owner request
 * 2026-12-12 (REQ-045). The photos stay outside the repository; only the
 * classes on the 1 m height grid and the derived tree points are kept.
 *
 * Classification per 1 m cell from its 5 x 5 photo pixels (thresholds
 * proposed, tuned by eye on the Goldberg area):
 * - vegetation where the mean NDVI (infrared against red) is above 0.22;
 *   among it, trees where the infrared brightness varies strongly around
 *   the cell (crowns with shadows) or the cell is dark, else lawn;
 * - without vegetation: sand (bright, warm), bare soil (brownish, a
 *   little green, such as beds), else paved.
 */

import type { BlockName } from './blocks.ts';

/** Ground classes of the 1 m grid. */
export const GROUND = {
  unknown: 0,
  grass: 1,
  tree: 2,
  paved: 3,
  soil: 4,
  sand: 5,
} as const;

/** Surface block of each class; trees stand on grass. */
export const GROUND_BLOCK: readonly (BlockName | null)[] = [null, 'grass', 'grass', 'paved', 'soil', 'sand'];

/** Photo pixels per metre (20 cm pixels). */
export const PHOTO_PX = 5;

/** Box mean over a (2r+1)² window, edges clamped. */
function boxMean(a: Float32Array, s: number, r: number): Float32Array {
  const out = new Float32Array(s * s);
  const k = 2 * r + 1;
  const tmp = new Float32Array(s * s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      let sum = 0;
      for (let d = -r; d <= r; d++) sum += a[y * s + Math.min(s - 1, Math.max(0, x + d))]!;
      tmp[y * s + x] = sum / k;
    }
  }
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      let sum = 0;
      for (let d = -r; d <= r; d++) sum += tmp[Math.min(s - 1, Math.max(0, y + d)) * s + x]!;
      out[y * s + x] = sum / k;
    }
  }
  return out;
}

/**
 * Classify `s` x `s` cells from RGBI photo pixels (`s * PHOTO_PX` per
 * side, row 0 in the south, 4 bytes per pixel).
 */
export function classifyGround(pixels: Uint8Array, s: number): Uint8Array {
  const w = s * PHOTO_PX;
  const n = s * s;
  const ndvi = new Float32Array(n);
  const nirStd = new Float32Array(n);
  const r = new Float32Array(n);
  const g = new Float32Array(n);
  const b = new Float32Array(n);
  const nir = new Float32Array(n);
  const count = PHOTO_PX * PHOTO_PX;
  for (let cy = 0; cy < s; cy++) {
    for (let cx = 0; cx < s; cx++) {
      let sr = 0, sg = 0, sb = 0, sn = 0, sn2 = 0, sv = 0;
      for (let py = 0; py < PHOTO_PX; py++) {
        for (let px = 0; px < PHOTO_PX; px++) {
          const i = ((cy * PHOTO_PX + py) * w + cx * PHOTO_PX + px) * 4;
          const R = pixels[i]!, G = pixels[i + 1]!, B = pixels[i + 2]!, N = pixels[i + 3]!;
          sr += R; sg += G; sb += B; sn += N; sn2 += N * N;
          sv += (N - R) / (N + R + 1);
        }
      }
      const c = cy * s + cx;
      r[c] = sr / count;
      g[c] = sg / count;
      b[c] = sb / count;
      nir[c] = sn / count;
      nirStd[c] = Math.sqrt(Math.max(0, sn2 / count - (sn / count) ** 2));
      ndvi[c] = sv / count;
    }
  }
  const tex = boxMean(nirStd, s, 1);
  const mean5 = boxMean(nir, s, 2);
  const sq = new Float32Array(n);
  for (let c = 0; c < n; c++) sq[c] = nir[c]! * nir[c]!;
  const sq5 = boxMean(sq, s, 2);
  const out = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    const bright = (r[c]! + g[c]! + b[c]!) / 3;
    if (ndvi[c]! > 0.22) {
      const vary = Math.sqrt(Math.max(0, sq5[c]! - mean5[c]! ** 2));
      out[c] = vary > 18 || tex[c]! > 22 || bright < 60 ? GROUND.tree : GROUND.grass;
    } else if (bright > 150 && r[c]! - b[c]! > 20 && r[c]! > g[c]! - 5) {
      out[c] = GROUND.sand;
    } else if (r[c]! - b[c]! > 18 && bright > 60 && bright <= 150 && ndvi[c]! > 0.05 && !(r[c]! > g[c]! + 25)) {
      out[c] = GROUND.soil;
    } else {
      out[c] = GROUND.paved;
    }
  }
  return out;
}

/**
 * Tree points in tree cells, at least `spacing` metres apart, picked in a
 * fixed pseudo-random order so the result is reproducible. Returned as
 * [east, north] metres relative to the grid centre.
 */
export function placeTrees(classes: Uint8Array, s: number, spacing = 5): Array<[number, number]> {
  const half = (s - 1) / 2;
  const cells: number[] = [];
  for (let c = 0; c < s * s; c++) if (classes[c] === GROUND.tree) cells.push(c);
  // Deterministic shuffle.
  let seed = 12345;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x80000000;
  };
  for (let k = cells.length - 1; k > 0; k--) {
    const j = Math.floor(rand() * (k + 1));
    [cells[k], cells[j]] = [cells[j]!, cells[k]!];
  }
  const grid = new Map<string, Array<[number, number]>>();
  const key = (x: number, z: number) => `${Math.floor(x / spacing)},${Math.floor(z / spacing)}`;
  const out: Array<[number, number]> = [];
  for (const c of cells) {
    const x = (c % s) - half;
    const z = Math.floor(c / s) - half;
    // Only cells well inside a crown area: most neighbours are trees too.
    let around = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = (c % s) + dx;
        const nz = Math.floor(c / s) + dz;
        if (nx >= 0 && nz >= 0 && nx < s && nz < s && classes[nz * s + nx] === GROUND.tree) around++;
      }
    }
    if (around < 7) continue;
    let free = true;
    for (let dz = -1; dz <= 1 && free; dz++) {
      for (let dx = -1; dx <= 1 && free; dx++) {
        for (const [px, pz] of grid.get(key(x + dx * spacing, z + dz * spacing)) ?? []) {
          if ((px - x) ** 2 + (pz - z) ** 2 < spacing * spacing) free = false;
        }
      }
    }
    if (!free) continue;
    out.push([x, z]);
    const k = key(x, z);
    grid.set(k, [...(grid.get(k) ?? []), [x, z]]);
  }
  return out;
}

/**
 * Bush points (hedges, shrubs in gardens) in tree cells that no tree crown
 * covers: at least `clear` metres from every tree and `spacing` metres
 * apart (proposed), scanned row by row so the result is reproducible.
 */
export function placeBushes(
  classes: Uint8Array,
  s: number,
  trees: ReadonlyArray<readonly [number, number]>,
  spacing = 2.5,
  clear = 3.5,
): Array<[number, number]> {
  const half = (s - 1) / 2;
  const cellOf = (x: number, z: number) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
  const near = new Map<string, Array<readonly [number, number]>>();
  const add = (p: readonly [number, number]) => {
    const k = cellOf(p[0], p[1]);
    near.set(k, [...(near.get(k) ?? []), p]);
  };
  const within = (x: number, z: number, r: number, pts: Map<string, Array<readonly [number, number]>>) => {
    const reach = Math.ceil(r / 4);
    for (let dz = -reach; dz <= reach; dz++) {
      for (let dx = -reach; dx <= reach; dx++) {
        for (const [px, pz] of pts.get(cellOf(x + dx * 4, z + dz * 4)) ?? []) {
          if ((px - x) ** 2 + (pz - z) ** 2 < r * r) return true;
        }
      }
    }
    return false;
  };
  for (const t of trees) add(t);
  const bushes = new Map<string, Array<readonly [number, number]>>();
  const out: Array<[number, number]> = [];
  for (let c = 0; c < s * s; c++) {
    if (classes[c] !== GROUND.tree) continue;
    const x = (c % s) - half;
    const z = Math.floor(c / s) - half;
    if (within(x, z, clear, near) || within(x, z, spacing, bushes)) continue;
    out.push([x, z]);
    const k = cellOf(x, z);
    bushes.set(k, [...(bushes.get(k) ?? []), [x, z]]);
  }
  return out;
}

// --- Ground file "GGR1": u16 samples per side, then one class byte per
// cell, row by row from the south-west, like the height grid.

export function encodeGround(classes: Uint8Array, samples: number): Uint8Array {
  const bytes = new Uint8Array(6 + classes.length);
  bytes.set([71, 71, 82, 49]);
  new DataView(bytes.buffer).setUint16(4, samples, true);
  bytes.set(classes, 6);
  return bytes;
}

export function decodeGround(bytes: Uint8Array): { samples: number; classes: Uint8Array } {
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'GGR1') throw new Error('bad ground file');
  const samples = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(4, true);
  if (bytes.length !== 6 + samples * samples) throw new Error('ground file size mismatch');
  return { samples, classes: bytes.slice(6) };
}
