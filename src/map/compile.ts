/**
 * Compile a human-editable map definition (authored in YAML) into a
 * voxel world. Shared by the build script, tests, and tooling.
 * Includes the helper generators for quickly creating buildings.
 *
 * The YAML is authored in real-world meters (matching map imagery);
 * toGrid() converts it to studs (x/z) and brick layers (y) at toy-figure
 * scale (REQ-026).
 */

import {
  BLOCK_IDS,
  BLOCK_NAMES,
  type BlockName,
  GROUND_BLOCKS,
  UNDERLAY_BLOCKS,
} from './blocks.ts';
import { createWorld, reserveLayers, setBlock, type VoxelWorld } from './model.ts';
import { applyPieceRecipe, PIECE_STYLES, type PieceStyle } from './pieces.ts';
import { metersToBricks, metersToStuds, PLATES_PER_BRICK } from './scale.ts';

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface GroundArea extends Rect {
  type: BlockName;
}

export interface BuildingDefinition {
  name: string;
  footprint: Rect;
  /** Number of floors; each floor is FLOOR_HEIGHT bricks (about 3 m). */
  floors: number;
}

export interface MapDefinition {
  name: string;
  size: { x: number; z: number; height: number };
  ground: {
    /** How many blocks deep the ground voxels go. */
    depth: number;
    /** Surface block outside all areas. */
    default: BlockName;
    /** Brick block used below the top brick layer. */
    subsurface: BlockName;
    /**
     * Plate laid twice under each surface plate, per surface type
     * (REQ-028): the top brick layer is surface + underlay + underlay.
     */
    underlay: Partial<Record<BlockName, BlockName>>;
    /** Width of the street ring around the map edge; 0 disables it. */
    streetRing: number;
    areas: GroundArea[];
  };
  buildings: BuildingDefinition[];
  /**
   * How each material is split into 1x1 to 2x4 pieces (REQ-029); `default`
   * applies to materials not listed.
   */
  pieces: Partial<Record<BlockName | 'default', PieceStyle>>;
}

/** Seed for the deterministic piece layout (REQ-029). */
export const PIECE_SEED = 1;
/** Ground bricks kept in the stored window; deeper dirt is implicit. */
const STORED_GROUND_BRICKS = 4;

/** Brick layers per floor: about 3 m at figure scale (7 x 0.44 m). */
export const FLOOR_HEIGHT = 7;

/** Brick rows (from the floor) that form each floor's window ribbon. */
export const WINDOW_ROWS: readonly number[] = [2, 3, 4];

/** Even number of studs covering a real-world length. */
function evenStuds(m: number): number {
  return 2 * Math.round(metersToStuds(m) / 2);
}

/**
 * Convert an inclusive rectangle of 1 m cells to inclusive studs: the
 * meter cell [min, max + 1) becomes the studs covering the same span.
 */
function rectToGrid<R extends Rect>(r: R): R {
  return {
    ...r,
    minX: metersToStuds(r.minX),
    maxX: metersToStuds(r.maxX + 1) - 1,
    minZ: metersToStuds(r.minZ),
    maxZ: metersToStuds(r.maxZ + 1) - 1,
  };
}

/**
 * Convert a meter-based definition to the grid: studs on x/z and plate
 * layers on y (whole bricks, so walls stay brick-aligned).
 */
export function toGrid(def: MapDefinition): MapDefinition {
  return {
    ...def,
    size: {
      x: evenStuds(def.size.x),
      z: evenStuds(def.size.z),
      height: metersToBricks(def.size.height) * PLATES_PER_BRICK,
    },
    ground: {
      ...def.ground,
      depth: metersToBricks(def.ground.depth) * PLATES_PER_BRICK,
      streetRing: metersToStuds(def.ground.streetRing),
      areas: def.ground.areas.map(rectToGrid),
    },
    buildings: def.buildings.map((b) => ({
      ...b,
      footprint: rectToGrid(b.footprint),
    })),
  };
}

function validateRect(r: Rect, name: string, def: MapDefinition): void {
  const hx = def.size.x / 2;
  const hz = def.size.z / 2;
  if (r.minX > r.maxX || r.minZ > r.maxZ) {
    throw new Error(`${name}: empty rectangle`);
  }
  if (r.minX < -hx || r.maxX >= hx || r.minZ < -hz || r.maxZ >= hz) {
    throw new Error(`${name}: rectangle leaves the map`);
  }
}

/** Validate a meter-based definition (checked at grid resolution). */
export function validateDefinition(meters: MapDefinition): void {
  const def = toGrid(meters);
  const { size, ground } = def;
  if (size.x <= 0 || size.z <= 0 || size.x % 2 !== 0 || size.z % 2 !== 0) {
    throw new Error('map size must be positive and even');
  }
  if (ground.depth < PLATES_PER_BRICK) {
    throw new Error('ground.depth must be at least one brick');
  }
  if (ground.depth >= size.height) {
    throw new Error('ground.depth must be below the map height');
  }
  for (const n of [ground.default, ...ground.areas.map((a) => a.type)]) {
    if (!GROUND_BLOCKS.includes(n)) {
      throw new Error(`unknown ground block: ${n}`);
    }
  }
  if (!(ground.subsurface in BLOCK_IDS)) {
    throw new Error(`unknown subsurface block: ${ground.subsurface}`);
  }
  const surfaces = new Set<BlockName>([
    ground.default,
    ...ground.areas.map((a) => a.type),
  ]);
  if (ground.streetRing > 0) surfaces.add('street');
  for (const n of surfaces) {
    const under = ground.underlay?.[n];
    if (!under) throw new Error(`ground.underlay: missing entry for ${n}`);
    if (!UNDERLAY_BLOCKS.includes(under)) {
      throw new Error(`ground.underlay: unknown underlay block ${under}`);
    }
  }
  for (const [name, style] of Object.entries(def.pieces ?? {})) {
    if (name !== 'default' && !(name in BLOCK_IDS)) {
      throw new Error(`pieces: unknown block ${name}`);
    }
    if (!PIECE_STYLES.includes(style)) {
      throw new Error(`pieces: unknown style ${style} for ${name}`);
    }
  }
  for (const a of def.ground.areas) validateRect(a, `area ${a.type}`, def);
  for (const b of def.buildings) {
    validateRect(b.footprint, `building ${b.name}`, def);
    if (b.floors < 1) throw new Error(`building ${b.name}: needs floors`);
    const top = ground.depth + (b.floors * FLOOR_HEIGHT + 1) * PLATES_PER_BRICK;
    if (top > size.height) {
      throw new Error(`building ${b.name}: exceeds map height ${size.height}`);
    }
  }
}

/** Surface block type at (x, z) per definition precedence. */
export function surfaceBlockAt(
  def: MapDefinition,
  x: number,
  z: number,
): BlockName {
  const ring = def.ground.streetRing;
  if (ring > 0) {
    const fromX = def.size.x / 2 - ring;
    const fromZ = def.size.z / 2 - ring;
    if (x < -fromX || x >= fromX || z < -fromZ || z >= fromZ) return 'street';
  }
  for (const a of def.ground.areas) {
    if (x >= a.minX && x <= a.maxX && z >= a.minZ && z <= a.maxZ) {
      return a.type;
    }
  }
  return def.ground.default;
}

/**
 * Helper generator: stamp one building (perimeter walls with one window
 * ribbon per floor, corners kept solid, flat roof slab) onto the world.
 */
export function stampBuilding(
  world: VoxelWorld,
  building: BuildingDefinition,
): void {
  const { footprint: f, floors } = building;
  const base = world.groundTop;
  const wallBricks = floors * FLOOR_HEIGHT;
  /** Fill one whole brick (three plate layers) at brick row `row`. */
  const brick = (x: number, row: number, z: number, id: number): void => {
    for (let p = 0; p < PLATES_PER_BRICK; p++) {
      setBlock(world, x, base + row * PLATES_PER_BRICK + p, z, id);
    }
  };
  for (let x = f.minX; x <= f.maxX; x++) {
    for (let z = f.minZ; z <= f.maxZ; z++) {
      const perimeter =
        x === f.minX || x === f.maxX || z === f.minZ || z === f.maxZ;
      const corner =
        (x === f.minX || x === f.maxX) && (z === f.minZ || z === f.maxZ);
      if (perimeter) {
        for (let row = 0; row < wallBricks; row++) {
          const window = WINDOW_ROWS.includes(row % FLOOR_HEIGHT) && !corner;
          brick(x, row, z, window ? BLOCK_IDS.window : BLOCK_IDS.wall);
        }
      }
      brick(x, wallBricks, z, BLOCK_IDS.roof);
    }
  }
}

/** Compile a meter-based definition into a brick-voxel world. */
export function compileMap(meters: MapDefinition): VoxelWorld {
  validateDefinition(meters);
  const def = toGrid(meters);
  const { size, ground } = def;
  const world = createWorld(size.x, size.z, size.height, ground.depth);
  const half = size.x / 2;
  const halfZ = size.z / 2;
  const subsurface = BLOCK_IDS[ground.subsurface];
  // The top brick layer is three plates: two underlay plates and the
  // surface plate on top (REQ-028); dirt bricks below. Only the top
  // ground bricks are stored; deeper dirt is each chunk's fill (REQ-037).
  const surfaceFrom = ground.depth - PLATES_PER_BRICK;
  const stored = Math.max(0, ground.depth - STORED_GROUND_BRICKS * PLATES_PER_BRICK);
  for (const chunk of world.chunks) {
    if (!chunk) continue;
    // An empty window with dirt below ground.depth, then store the top.
    chunk.fill = subsurface;
    chunk.base = ground.depth;
    reserveLayers(chunk, stored, ground.depth);
  }
  for (let x = -half; x < half; x++) {
    for (let z = -halfZ; z < halfZ; z++) {
      const surfaceName = surfaceBlockAt(def, x, z);
      const surface = BLOCK_IDS[surfaceName];
      const underlay = BLOCK_IDS[ground.underlay[surfaceName]!];
      for (let y = surfaceFrom; y < ground.depth; y++) {
        setBlock(world, x, y, z, y === ground.depth - 1 ? surface : underlay);
      }
    }
  }
  for (const b of def.buildings) stampBuilding(world, b);
  const styles = def.pieces;
  world.pieceRecipe = {
    seed: PIECE_SEED,
    styles: Uint8Array.from(BLOCK_NAMES, (name) =>
      PIECE_STYLES.indexOf(styles[name] ?? styles.default ?? 'mixed'),
    ),
  };
  applyPieceRecipe(world, PLATES_PER_BRICK);
  return world;
}
