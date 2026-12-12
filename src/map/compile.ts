/**
 * Compile a human-editable map definition (authored in YAML) into a
 * voxel world. Shared by the build script, tests, and tooling.
 * Includes the helper generators for quickly creating buildings.
 */

import { BLOCK_IDS, type BlockName, GROUND_BLOCKS } from './blocks.ts';
import { createWorld, setBlock, type VoxelWorld } from './model.ts';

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
  /** Number of floors; each floor is FLOOR_HEIGHT blocks (about 3 m). */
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
    /** Block used below the surface layer. */
    subsurface: BlockName;
    /** Width of the street ring around the map edge; 0 disables it. */
    streetRing: number;
    areas: GroundArea[];
  };
  buildings: BuildingDefinition[];
}

/** Wall rows per floor: wall, window ribbon, wall — about 3 m per floor. */
export const FLOOR_HEIGHT = 3;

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

export function validateDefinition(def: MapDefinition): void {
  const { size, ground } = def;
  if (size.x <= 0 || size.z <= 0 || size.x % 2 !== 0 || size.z % 2 !== 0) {
    throw new Error('map size must be positive and even');
  }
  if (ground.depth < 1) throw new Error('ground.depth must be at least 1');
  for (const n of [ground.default, ...ground.areas.map((a) => a.type)]) {
    if (!GROUND_BLOCKS.includes(n)) {
      throw new Error(`unknown ground block: ${n}`);
    }
  }
  if (!(ground.subsurface in BLOCK_IDS)) {
    throw new Error(`unknown subsurface block: ${ground.subsurface}`);
  }
  for (const a of def.ground.areas) validateRect(a, `area ${a.type}`, def);
  for (const b of def.buildings) {
    validateRect(b.footprint, `building ${b.name}`, def);
    if (b.floors < 1) throw new Error(`building ${b.name}: needs floors`);
    const top = ground.depth + b.floors * FLOOR_HEIGHT + 1;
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
  const wallTop = floors * FLOOR_HEIGHT;
  for (let x = f.minX; x <= f.maxX; x++) {
    for (let z = f.minZ; z <= f.maxZ; z++) {
      const perimeter =
        x === f.minX || x === f.maxX || z === f.minZ || z === f.maxZ;
      const corner =
        (x === f.minX || x === f.maxX) && (z === f.minZ || z === f.maxZ);
      if (perimeter) {
        for (let dy = 0; dy < wallTop; dy++) {
          const window = dy % FLOOR_HEIGHT === 1 && !corner;
          setBlock(
            world,
            x,
            base + dy,
            z,
            window ? BLOCK_IDS.window : BLOCK_IDS.wall,
          );
        }
      }
      setBlock(world, x, base + wallTop, z, BLOCK_IDS.roof);
    }
  }
}

/** Compile the full definition into a voxel world. */
export function compileMap(def: MapDefinition): VoxelWorld {
  validateDefinition(def);
  const { size, ground } = def;
  const world = createWorld(size.x, size.z, size.height, ground.depth);
  const half = size.x / 2;
  const halfZ = size.z / 2;
  const subsurface = BLOCK_IDS[ground.subsurface];
  for (let x = -half; x < half; x++) {
    for (let z = -halfZ; z < halfZ; z++) {
      const surface = BLOCK_IDS[surfaceBlockAt(def, x, z)];
      for (let y = 0; y < ground.depth; y++) {
        setBlock(world, x, y, z, y === ground.depth - 1 ? surface : subsurface);
      }
    }
  }
  for (const b of def.buildings) stampBuilding(world, b);
  return world;
}
