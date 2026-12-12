/**
 * Pure building model for REQ-020: the first two school buildings,
 * approximated as coarse block shells in the south-west map quadrant.
 * Footprints are rough approximations from owner-supplied public map
 * imagery (2026-12-12); they are deliberately not precise floor plans.
 * Keep this module free of rendering/DOM imports so it stays unit-testable.
 */

export type BlockType = 'wall' | 'window' | 'roof';

export interface Block {
  x: number;
  y: number;
  z: number;
  type: BlockType;
}

export interface Building {
  name: string;
  /** Inclusive block-grid footprint; a block at x occupies [x, x + 1). */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floors: number;
}

/** Wall rows per floor: wall, window ribbon, wall. */
export const FLOOR_HEIGHT = 3;

/** Horizontal collision radius of the player, in blocks. */
export const PLAYER_RADIUS = 0.35;

/**
 * The two bottom-left campus buildings from the owner-supplied map:
 * a west wing and the wing offset to its south-east. Per the owner,
 * both have two floors, each about 3 m (3 blocks) high.
 */
export const BUILDINGS: readonly Building[] = [
  { name: 'west-wing', minX: -27, maxX: -14, minZ: -13, maxZ: -5, floors: 2 },
  { name: 'south-wing', minX: -18, maxX: -4, minZ: -26, maxZ: -17, floors: 2 },
];

function isCorner(b: Building, x: number, z: number): boolean {
  return (x === b.minX || x === b.maxX) && (z === b.minZ || z === b.maxZ);
}

function isPerimeter(b: Building, x: number, z: number): boolean {
  return x === b.minX || x === b.maxX || z === b.minZ || z === b.maxZ;
}

/**
 * Generate the exterior shell of one building: perimeter walls with a
 * window ribbon per floor (corners stay wall) and a flat roof slab.
 */
export function generateBuildingBlocks(b: Building): Block[] {
  const blocks: Block[] = [];
  const wallTop = b.floors * FLOOR_HEIGHT;
  for (let x = b.minX; x <= b.maxX; x++) {
    for (let z = b.minZ; z <= b.maxZ; z++) {
      if (isPerimeter(b, x, z)) {
        for (let y = 0; y < wallTop; y++) {
          const isWindowRow = y % FLOOR_HEIGHT === 1;
          const type: BlockType =
            isWindowRow && !isCorner(b, x, z) ? 'window' : 'wall';
          blocks.push({ x, y, z, type });
        }
      }
      blocks.push({ x, y: wallTop, z, type: 'roof' });
    }
  }
  return blocks;
}

/** All blocks of all buildings. */
export function generateAllBuildingBlocks(): Block[] {
  return BUILDINGS.flatMap(generateBuildingBlocks);
}

function isBlockedAt(x: number, z: number, radius: number): boolean {
  return BUILDINGS.some(
    (b) =>
      x > b.minX - radius &&
      x < b.maxX + 1 + radius &&
      z > b.minZ - radius &&
      z < b.maxZ + 1 + radius,
  );
}

/**
 * Resolve a horizontal move against the building footprints, axis by
 * axis, so the player stops at walls and slides along them.
 */
export function resolveBuildingCollision(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  radius: number = PLAYER_RADIUS,
): { x: number; z: number } {
  const x = isBlockedAt(toX, fromZ, radius) ? fromX : toX;
  const z = isBlockedAt(x, toZ, radius) ? fromZ : toZ;
  return { x, z };
}
