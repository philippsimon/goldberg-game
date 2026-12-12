/**
 * Snow plates (REQ-064): in winter white 1x1 plates lie at random on
 * grass, meadows, bushes and tree crowns and flat roofs. Laid on each
 * toy-brick chunk as it arrives; the same studs for every player because
 * the choice comes from the position.
 */

import { AIR, BLOCK_IDS } from './blocks.ts';
import { CHUNK_SIZE, getBlock, getShape, gridChunk, setBlock, type VoxelWorld } from './model.ts';
import { hash01 } from './vegetation.ts';

/** Share of suitable studs that get a snow plate (proposed). */
export const SNOW_SHARE = 1 / 6;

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
export function snowWhenTiled(world: VoxelWorld, share = SNOW_SHARE): boolean {
  const tiler = world.tiler;
  if (!tiler) return false;
  world.tiler = (w, cx, cz) => {
    tiler(w, cx, cz);
    scatterSnow(w, cx, cz, share);
  };
  return true;
}

/** Lay snow plates on the toy-brick chunk (cx, cz); returns how many. */
export function scatterSnow(world: VoxelWorld, cx: number, cz: number, share = SNOW_SHARE): number {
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
      if (hash01(x, z, 4711) >= share) continue;
      let y = top;
      while (y >= chunk.base && getBlock(world, x, y, z) === AIR) y--;
      if (y < chunk.base || y + 1 >= world.height) continue;
      // Only on a stud top of a suitable surface, not on a slope or a
      // piece already holding something.
      if (!SNOWY.has(getBlock(world, x, y, z))) continue;
      if (getBlock(world, x, y + 1, z) !== AIR || getShape(world, x, y + 1, z) !== 0) continue;
      setBlock(world, x, y + 1, z, BLOCK_IDS.snow);
      laid++;
    }
  }
  return laid;
}
