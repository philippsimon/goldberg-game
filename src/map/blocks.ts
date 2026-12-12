/**
 * Block registry for the voxel world (REQ-022/REQ-023).
 * Every world cell holds one byte; 0 is air. The world is a mutable
 * voxel grid so blocks (including floor and walls) can be destroyed
 * in a later version.
 */

export const AIR = 0;

export const BLOCK_IDS = {
  air: 0,
  grass: 1,
  street: 2,
  paved: 3,
  sport: 4,
  wall: 5,
  window: 6,
  roof: 7,
  dirt: 8,
} as const;

export type BlockName = keyof typeof BLOCK_IDS;
export type BlockId = (typeof BLOCK_IDS)[BlockName];

export const BLOCK_NAMES: readonly BlockName[] = [
  'air',
  'grass',
  'street',
  'paved',
  'sport',
  'wall',
  'window',
  'roof',
  'dirt',
];

/** Ground-surface block names usable in map ground definitions. */
export const GROUND_BLOCKS: readonly BlockName[] = [
  'grass',
  'street',
  'paved',
  'sport',
];

export function isSolid(id: number): boolean {
  return id !== AIR;
}
