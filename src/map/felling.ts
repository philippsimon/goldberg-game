/**
 * What a crashing car breaks (REQ-097): brick walls piece by piece, and
 * trees as a whole, so no crown is left floating. Deterministic, so in a
 * group game everyone can replay a felled tree from its trunk alone.
 */

import { BLOCK_IDS, blockShape, materialOf } from './blocks.ts';
import { getBlock, type VoxelWorld } from './model.ts';
import { type Piece, pieceAt, removePiece } from './pieces.ts';
import { PLATES_PER_BRICK } from './scale.ts';

/** Widest crown around its trunk, studs. */
const CROWN_RADIUS = 6;
/** Leaves lower than this above the ground are bushes, plates. */
const CROWN_FROM = 9;
/** Highest crown above the top of its trunk, plates. */
const CROWN_TOP = 36;
/** Columns this far from a felled trunk must be loaded, studs. */
export const FELL_REACH = 2 * CROWN_RADIUS;

/**
 * Whether a car can break a block: walls, roofs, fences and wood, but
 * not the ground (plates and solid earth), so nobody digs with a car.
 */
export function smashable(id: number): boolean {
  const material = materialOf(id);
  return id !== BLOCK_IDS.air && blockShape(material) === 'brick' && material !== BLOCK_IDS.dirt && material !== BLOCK_IDS.leaves;
}

/** Remove the tree whose trunk covers cell (x, y, z); returns its pieces. */
export function fellTree(world: VoxelWorld, x: number, y: number, z: number): Piece[] {
  const wood = (cx: number, cy: number, cz: number): boolean => getBlock(world, cx, cy, cz) === BLOCK_IDS.wood;
  if (!wood(x, y, z)) return [];
  let base = y;
  while (base > 0 && wood(x, base - 1, z)) base--;
  let top = y;
  while (wood(x, top + 1, z)) top++;
  const foot = pieceAt(world, x, base, z, PLATES_PER_BRICK)!;
  const inTrunk = (cx: number, cz: number): boolean =>
    cx >= foot.x && cx < foot.x + foot.w && cz >= foot.z && cz < foot.z + foot.d;
  // Crowns of a forest touch: a leaf belongs to the nearest trunk.
  const others: Array<[number, number]> = [];
  for (let dz = -FELL_REACH; dz <= FELL_REACH; dz++) {
    for (let dx = -FELL_REACH; dx <= FELL_REACH; dx++) {
      if (inTrunk(x + dx, z + dz)) continue;
      for (let cy = base; cy <= top; cy += PLATES_PER_BRICK) {
        if (!wood(x + dx, cy, z + dz)) continue;
        others.push([x + dx + 0.5, z + dz + 0.5]);
        break;
      }
    }
  }
  const midX = foot.x + foot.w / 2;
  const midZ = foot.z + foot.d / 2;
  const mine = (p: Piece): boolean => {
    const px = p.x + p.w / 2;
    const pz = p.z + p.d / 2;
    const d = Math.hypot(px - midX, pz - midZ);
    return d <= CROWN_RADIUS && others.every(([ox, oz]) => Math.hypot(px - ox, pz - oz) >= d);
  };
  const removed: Piece[] = [];
  const take = (cx: number, cy: number, cz: number): void => {
    const p = removePiece(world, cx, cy, cz, PLATES_PER_BRICK);
    if (p) removed.push(p);
  };
  for (let dz = -CROWN_RADIUS; dz <= CROWN_RADIUS; dz++) {
    for (let dx = -CROWN_RADIUS; dx <= CROWN_RADIUS; dx++) {
      for (let cy = base + CROWN_FROM; cy <= top + CROWN_TOP; cy++) {
        if (getBlock(world, x + dx, cy, z + dz) !== BLOCK_IDS.leaves) continue;
        if (mine(pieceAt(world, x + dx, cy, z + dz, PLATES_PER_BRICK)!)) take(x + dx, cy, z + dz);
      }
    }
  }
  for (let cy = base; cy <= top; cy++) {
    for (let cz = foot.z; cz < foot.z + foot.d; cz++) {
      for (let cx = foot.x; cx < foot.x + foot.w; cx++) if (wood(cx, cy, cz)) take(cx, cy, cz);
    }
  }
  return removed;
}
