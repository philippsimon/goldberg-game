/**
 * Snow plates (REQ-064): in winter white 1x1 plates lie at random on
 * grass, meadows, bushes and tree crowns and flat roofs. Laid on each
 * toy-brick chunk as it arrives; the same studs for every player because
 * the choice comes from the position.
 */

import { AIR, BLOCK_IDS } from './blocks.ts';
import { CHUNK_SIZE, getBlock, getShape, gridChunk, setBlock, type VoxelWorld } from './model.ts';
import { hash01 } from './vegetation.ts';

/**
 * Snow amount (REQ-064, REQ-071): up to 1 the share of suitable studs
 * with a snow plate; above 1 every such stud has one and some get more
 * plates stacked, up to MAX_SNOW_PLATES. The same stud always comes
 * first, so more snow only adds plates. Default proposed: 1/6.
 */
export const SNOW_SHARE = 1 / 6;
/** Most snow plates on one stud. */
export const MAX_SNOW_PLATES = 3;

/** Snow amount from `?snow=` (0 to MAX_SNOW_PLATES), if given. */
export function snowFromQuery(search: string): number | null {
  const raw = new URLSearchParams(search).get('snow');
  if (raw === null || raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? clampSnow(n) : null;
}

/** An amount kept between 0 and MAX_SNOW_PLATES. */
export function clampSnow(amount: number): number {
  return Number.isFinite(amount) ? Math.min(MAX_SNOW_PLATES, Math.max(0, amount)) : SNOW_SHARE;
}

/** Plates on a stud whose fixed random value is `h` (0 to 1). */
export function snowPlates(h: number, amount: number): number {
  return Math.max(0, Math.min(MAX_SNOW_PLATES, Math.floor(amount - h) + 1));
}

/** Surfaces snow lies on: grass, plants and flat roofs. */
const SNOWY: ReadonlySet<number> = new Set<number>([
  BLOCK_IDS.grass,
  BLOCK_IDS.meadow,
  BLOCK_IDS.moss,
  BLOCK_IDS.leaves,
  BLOCK_IDS.roof,
  BLOCK_IDS.sedum,
  BLOCK_IDS.palegreen,
  BLOCK_IDS.concrete,
]);

/**
 * Lay the snow on each chunk when its pieces are laid out, the first time
 * the chunk is drawn up close or changed, instead of when it arrives: the
 * layout is the expensive part and many chunks arrive at once while
 * walking. Returns false when the world has no lazy piece layout (then
 * scatter on arrival).
 */
export function snowWhenTiled(world: VoxelWorld, amount: number | (() => number) = SNOW_SHARE): boolean {
  const tiler = world.tiler;
  if (!tiler) return false;
  const current = typeof amount === 'number' ? () => amount : amount;
  world.tiler = (w, cx, cz) => {
    tiler(w, cx, cz);
    scatterSnow(w, cx, cz, current());
  };
  return true;
}

/** Lay snow plates on the toy-brick chunk (cx, cz); returns how many. */
export function scatterSnow(world: VoxelWorld, cx: number, cz: number, amount = SNOW_SHARE): number {
  const chunk = gridChunk(world, cx, cz);
  if (!chunk || chunk.layers === 0) return 0;
  const x0 = cx * CHUNK_SIZE - world.sizeX / 2;
  const z0 = cz * CHUNK_SIZE - world.sizeZ / 2;
  const top = Math.min(world.height, chunk.base + chunk.layers) - 1;
  let laid = 0;
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const x = x0 + lx;
      const z = z0 + lz;
      const plates = snowPlates(hash01(x, z, 4711), amount);
      if (plates === 0) continue;
      let y = top;
      while (y >= chunk.base && getBlock(world, x, y, z) === AIR) y--;
      if (y < chunk.base || y + 1 >= world.height) continue;
      // Only on a stud top of a suitable surface, not on a slope or a
      // piece already holding something.
      if (!SNOWY.has(getBlock(world, x, y, z))) continue;
      if (getBlock(world, x, y + 1, z) !== AIR || getShape(world, x, y + 1, z) !== 0) continue;
      for (let p = 1; p <= plates && y + p < world.height; p++) {
        if (getBlock(world, x, y + p, z) !== AIR) break;
        setBlock(world, x, y + p, z, BLOCK_IDS.snow);
        laid++;
      }
    }
  }
  return laid;
}

/**
 * Take the scattered snow off chunk (cx, cz) and lay it again with a new
 * amount (REQ-071): plates of snow lying on a snowy surface go, then the
 * new amount is laid. Returns the plates laid.
 */
export function rescatterSnow(world: VoxelWorld, cx: number, cz: number, amount: number): number {
  const chunk = gridChunk(world, cx, cz);
  if (!chunk || chunk.layers === 0) return 0;
  const x0 = cx * CHUNK_SIZE - world.sizeX / 2;
  const z0 = cz * CHUNK_SIZE - world.sizeZ / 2;
  const top = Math.min(world.height, chunk.base + chunk.layers) - 1;
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const x = x0 + lx;
      const z = z0 + lz;
      let y = top;
      while (y >= chunk.base && getBlock(world, x, y, z) === AIR) y--;
      let s = y;
      while (s >= chunk.base && getBlock(world, x, s, z) === BLOCK_IDS.snow) s--;
      if (s === y || s < chunk.base || !SNOWY.has(getBlock(world, x, s, z))) continue;
      for (let p = s + 1; p <= y; p++) setBlock(world, x, p, z, AIR);
    }
  }
  return scatterSnow(world, cx, cz, amount);
}
