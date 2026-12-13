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
  gravel: 9,
  earth: 10,
  sand: 11,
  playground: 12,
  // Surroundings (REQ-038): forest canopy, fields, water.
  leaves: 13,
  field: 14,
  water: 15,
  // Trees (REQ-039): trunks; forest floor.
  wood: 16,
  moss: 17,
  // More ground types (REQ-039): meadow, garden soil, flower beds, rails.
  meadow: 18,
  soil: 19,
  flowers: 20,
  rail: 21,
  // Buildings (REQ-041): roof tiles, plastered walls, grey concrete.
  tile: 22,
  plaster: 23,
  concrete: 24,
  // School details (REQ-044): planted green roofs and solar panels.
  sedum: 25,
  solar: 26,
  // Lattice fence elements 1 x 4 x 2 (REQ-043, part 3185), see-through.
  fence: 27,
  // More school details (REQ-051): pale green roof, orange facade panels.
  palegreen: 28,
  orange: 29,
  // Snow (REQ-064): white 1x1 plates lying on grass, plants and roofs.
  snow: 30,
  // Snow tile left by a snowball (REQ-066): a 1x1 tile without studs.
  snowtile: 31,
  // Clear glass bricks for buildings that can be entered (REQ-076).
  glass: 32,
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
  'gravel',
  'earth',
  'sand',
  'playground',
  'leaves',
  'field',
  'water',
  'wood',
  'moss',
  'meadow',
  'soil',
  'flowers',
  'rail',
  'tile',
  'plaster',
  'concrete',
  'sedum',
  'solar',
  'fence',
  'palegreen',
  'orange',
  'snow',
  'snowtile',
  'glass',
];

/**
 * Slope bricks (REQ-041) use the ids from SLOPE_BASE up: 32 per roof
 * material, eight forms in each of four downhill directions. They are
 * drawn with the material's texture.
 */
export const SLOPE_BASE = 128;
/** Materials slope bricks come in, by slope material index. */
export const SLOPE_MATERIALS: readonly number[] = [
  BLOCK_IDS.tile,
  BLOCK_IDS.roof,
  BLOCK_IDS.wall,
  BLOCK_IDS.plaster,
];

export function isSlope(id: number): boolean {
  return id >= SLOPE_BASE && id < SLOPE_BASE + SLOPE_MATERIALS.length * 32;
}

/** The plain material a block is made of: slope bricks map to theirs. */
export function materialOf(id: number): number {
  return isSlope(id) ? SLOPE_MATERIALS[(id - SLOPE_BASE) >> 5]! : id;
}

/** Plate blocks that may lie under a ground surface plate (REQ-028). */
export const UNDERLAY_BLOCKS: readonly BlockName[] = ['gravel', 'earth'];

/** Ground-surface block names usable in map ground definitions. */
export const GROUND_BLOCKS: readonly BlockName[] = [
  'grass',
  'street',
  'paved',
  'sport',
  'sand',
  'playground',
];

export function isSolid(id: number): boolean {
  return id !== AIR;
}

/**
 * Flat tiles without studs (REQ-039): streets, paving, sports surfaces,
 * water and rails.
 */
const STUDLESS: ReadonlySet<number> = new Set<number>([
  BLOCK_IDS.fence,
  BLOCK_IDS.street,
  BLOCK_IDS.paved,
  BLOCK_IDS.sport,
  BLOCK_IDS.water,
  BLOCK_IDS.rail,
  BLOCK_IDS.snowtile,
]);

export function hasStuds(id: number): boolean {
  // Of a slope brick only its top row has studs (form 0, REQ-042).
  return !STUDLESS.has(id) && (!isSlope(id) || ((id - SLOPE_BASE) & 7) === 0);
}

/** Whether a block stops the player; water can be walked into (REQ-039). */
export function blocksMovement(id: number): boolean {
  // Water is waded through (REQ-039); bushes and tree crowns are walked
  // through (REQ-048), and so are snow plates, slowly (REQ-078).
  return id !== AIR && id !== BLOCK_IDS.water && id !== BLOCK_IDS.leaves && id !== BLOCK_IDS.snow;
}

/**
 * Shape of each block (REQ-028): a brick fills PLATES_PER_BRICK aligned
 * grid layers and is placed and removed as a whole; a plate fills one.
 */
export type BlockShape = 'brick' | 'plate';

const PLATE_BLOCKS: ReadonlySet<number> = new Set<number>([
  BLOCK_IDS.grass,
  BLOCK_IDS.street,
  BLOCK_IDS.paved,
  BLOCK_IDS.sport,
  BLOCK_IDS.gravel,
  BLOCK_IDS.earth,
  BLOCK_IDS.sand,
  BLOCK_IDS.playground,
  BLOCK_IDS.field,
  BLOCK_IDS.water,
  BLOCK_IDS.moss,
  BLOCK_IDS.meadow,
  BLOCK_IDS.soil,
  BLOCK_IDS.flowers,
  BLOCK_IDS.rail,
  BLOCK_IDS.snow,
  BLOCK_IDS.snowtile,
]);

export function blockShape(id: number): BlockShape {
  return PLATE_BLOCKS.has(id) ? 'plate' : 'brick';
}

/** Layers [from, to] occupied by the piece containing layer y. */
export function pieceLayers(
  id: number,
  y: number,
  platesPerBrick: number,
): [number, number] {
  if (blockShape(id) === 'plate') return [y, y];
  const from = y - (((y % platesPerBrick) + platesPerBrick) % platesPerBrick);
  return [from, from + platesPerBrick - 1];
}
