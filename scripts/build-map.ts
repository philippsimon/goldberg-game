/**
 * Compile every map source in maps/*.yaml into the compact binary the
 * game loads (REQ-022). A source with `type: area` is a real-area map
 * (REQ-036) built from the height grid and feature files next to it.
 * Usage: npm run map:generate [-- --check]
 * --check verifies the compiled output is up to date without writing.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { parse } from 'yaml';

import {
  type AreaBuilding,
  type BuildingLook,
  type ExtraBuilding,
  type WaterTowerSite,
  type AreaFeature,
  areaGridSize,
  compileArea,
  decodeHeights,
  decodeRegion,
  plateLayerOf,
} from '../src/map/area.ts';
import { BLOCK_NAMES } from '../src/map/blocks.ts';
import { decodeGround } from '../src/map/ground.ts';
import { METERS_PER_STUD } from '../src/map/scale.ts';
import {
  addToOverview,
  createOverview,
  decodeHeightGrid,
  encodeOverview,
  encodeTile,
  generateTile,
  gridMinimum,
  indexSources,
  type SurroundingsBuilding,
  type SurroundingsMeta,
  tilesPerSide,
} from '../src/map/surroundings.ts';
import { encodeWorld } from '../src/map/binary.ts';
import { encodeTile as encodeLegoTile, legoMetaOf, legoTilesOf } from '../src/map/legoTiles.ts';
import { compileMap, type MapDefinition } from '../src/map/compile.ts';
import type { VoxelWorld } from '../src/map/model.ts';

const OUT_DIR = 'public/maps';
const check = process.argv.includes('--check');

interface AreaDefinition {
  name: string;
  type: 'area';
  depth: number;
  headroom: number;
  heights: string;
  features: string;
  /** LoD2 building file and the buildings (ids, with all parts) to build. */
  buildingData?: string;
  buildings?: string[] | 'all';
  /** Ground classes and tree points from aerial photos (REQ-045). */
  ground?: string;
  /** Toy-brick region (REQ-047): only chunks touching it are built. */
  region?: string;
  photoTrees?: string;
  /** Fences around large sports grounds (REQ-043). */
  sportFences?: { minArea: number; elements: number };
  /** Raised planting beds, metres [west, south, east, north] (REQ-051). */
  beds?: Array<[number, number, number, number]>;
  /** Named streets and paths shown while walking on them (REQ-072). */
  streets?: string;
  /** Covered walkways missing from LoD2 (REQ-052). */
  canopies?: Array<{ ring: Array<[number, number]>; height: number }>;
  /** Buildings missing from LoD2 (REQ-053). */
  extraBuildings?: ExtraBuilding[];
  /** The water tower built from bricks in place of its LoD2 block (REQ-075). */
  waterTower?: WaterTowerSite;
  /** Roof details per building or part id (REQ-044). */
  looks?: Record<string, BuildingLook>;
  /** Duplo-size surroundings (REQ-038) generated into public/maps/<name>/. */
  surroundings?: {
    halfStuds: number;
    heights: string;
    features: string;
    buildings: string;
  };
}

/** Tree and bush points from aerial photos (REQ-045). */
function photoPlants(path: string): {
  photoTrees: Array<[number, number]>;
  photoBushes: Array<[number, number]>;
} {
  const data = JSON.parse(readFileSync(path, 'utf8')) as {
    trees: Array<[number, number]>;
    bushes?: Array<[number, number]>;
  };
  return { photoTrees: data.trees, photoBushes: data.bushes ?? [] };
}

/** Ground classes of an area, checked against its height grid. */
function groundOf(path: string, samples: number): Uint8Array {
  const ground = decodeGround(gunzipSync(readFileSync(path)));
  if (ground.samples !== samples) throw new Error(`${path}: ground grid does not match the heights`);
  return ground.classes;
}

/** Surroundings to generate after the area's voxel map. */
interface PendingSurroundings {
  def: NonNullable<AreaDefinition['surroundings']>;
  name: string;
  innerHalfStuds: number;
  toPlates: (h: number) => number;
  hashInput: string;
  grid: ReturnType<typeof decodeHeightGrid>;
  /** Drawn round, as wide as its tank, instead of its LoD2 block (REQ-075). */
  tower?: WaterTowerSite;
}
const pending: PendingSurroundings[] = [];

/**
 * Hash of everything a tiled area map is compiled from (REQ-047): the
 * source, its data files and the compiler. Unchanged maps are not built
 * again, which takes minutes for the whole Goldberg.
 */
function areaHash(source: string, def: AreaDefinition): string {
  const hash = createHash('sha256');
  hash.update(readFileSync(source));
  const files = [def.heights, def.features, def.buildingData, def.ground, def.photoTrees, def.region];
  for (const f of files) if (f) hash.update(readFileSync(`maps/${f}`));
  const code = readdirSync('src/map')
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .sort()
    .map((f) => `src/map/${f}`);
  for (const f of [...code, 'scripts/build-map.ts']) hash.update(readFileSync(f));
  return hash.digest('hex');
}

/** The hash stored with a map's toy-brick tiles, if any. */
function storedLegoHash(name: string): string | undefined {
  const file = `${OUT_DIR}/${name}/lego/meta.json`;
  if (!existsSync(file)) return undefined;
  return (JSON.parse(readFileSync(file, 'utf8')) as { hash?: string }).hash;
}

function compileSource(source: string): {
  name: string;
  world: VoxelWorld | null;
  tiled?: boolean;
  hash?: string;
} {
  const def = parse(readFileSync(source, 'utf8')) as MapDefinition | AreaDefinition;
  if (!def || typeof def.name !== 'string' || !/^[a-z0-9-]+$/.test(def.name)) {
    throw new Error(`${source}: map needs a kebab-case name`);
  }
  if ('type' in def && def.type === 'area') {
    const grid = decodeHeights(gunzipSync(readFileSync(`maps/${def.heights}`)));
    const data = JSON.parse(readFileSync(`maps/${def.features}`, 'utf8')) as {
      halfSize: number;
      features: AreaFeature[];
    };
    if (grid.samples !== 2 * data.halfSize + 1) {
      throw new Error(`${source}: height grid does not match the feature area`);
    }
    let buildings: AreaBuilding[] = [];
    if (def.buildings?.length) {
      if (!def.buildingData) throw new Error(`${source}: buildings need buildingData`);
      const all = (
        JSON.parse(readFileSync(`maps/${def.buildingData}`, 'utf8')) as {
          buildings: AreaBuilding[];
        }
      ).buildings;
      // `all` (owner request 2026-12-12): every building of the data.
      const ids =
        def.buildings === 'all' ? [...new Set(all.map((b) => b.id.split('#')[0]!))] : def.buildings;
      for (const id of ids) {
        const parts = all.filter((b) => b.id === id || b.id.startsWith(`${id}#`));
        if (parts.length === 0) throw new Error(`${source}: unknown building ${id}`);
        buildings = buildings.concat(
          parts.map((b) => {
            const look = def.looks?.[b.id] ?? def.looks?.[id];
            if (look?.roof && !BLOCK_NAMES.includes(look.roof)) {
              throw new Error(`${source}: unknown roof block ${look.roof}`);
            }
            if (look?.accent && !BLOCK_NAMES.includes(look.accent)) {
              throw new Error(`${source}: unknown accent block ${look.accent}`);
            }
            return look ? { ...b, look } : b;
          }),
        );
      }
    }
    let datum: number | undefined;
    if (def.surroundings) {
      const sur = def.surroundings;
      const grid = decodeHeightGrid(gunzipSync(readFileSync(`maps/${sur.heights}`)));
      let innerMin = Infinity;
      for (const h of grid.heights) innerMin = Math.min(innerMin, h);
      for (const h of decodeHeights(gunzipSync(readFileSync(`maps/${def.heights}`))).heights) {
        innerMin = Math.min(innerMin, h);
      }
      datum = Math.floor(Math.min(innerMin, gridMinimum(grid)));
      const hash = createHash('sha256');
      for (const f of [sur.heights, sur.features, sur.buildings]) hash.update(readFileSync(`maps/${f}`));
      for (const f of ['src/map/surroundings.ts', 'src/map/area.ts', 'src/map/scale.ts']) {
        hash.update(readFileSync(f));
      }
      hash.update(JSON.stringify({ datum, depth: def.depth, sur, tower: def.waterTower }));
      pending.push({
        def: sur,
        name: def.name,
        innerHalfStuds: 0,
        toPlates: plateLayerOf(def.depth, datum),
        hashInput: hash.digest('hex'),
        grid,
        ...(def.waterTower ? { tower: def.waterTower } : {}),
      });
    }
    const hash = areaHash(source, def);
    if (storedLegoHash(def.name) === hash) {
      const last = pending[pending.length - 1];
      if (last && last.name === def.name) {
        last.innerHalfStuds = def.region ? 0 : areaGridSize(data.halfSize) / 2;
      }
      return { name: def.name, world: null, tiled: true, hash };
    }
    const world = compileArea({
        name: def.name,
        halfSize: data.halfSize,
        samples: grid.samples,
        heights: grid.heights,
        features: data.features,
        buildings,
        ...(def.sportFences ? { sportFences: def.sportFences } : {}),
        ...(def.beds ? { beds: def.beds } : {}),
        ...(def.canopies ? { canopies: def.canopies } : {}),
        ...(def.extraBuildings ? { extraBuildings: def.extraBuildings } : {}),
        ...(def.waterTower ? { waterTower: def.waterTower } : {}),
        ...(def.ground ? { ground: groundOf(`maps/${def.ground}`, grid.samples) } : {}),
        ...(def.region ? { region: decodeRegion(gunzipSync(readFileSync(`maps/${def.region}`))) } : {}),
        ...(def.photoTrees ? photoPlants(`maps/${def.photoTrees}`) : {}),
        depth: def.depth,
        headroom: def.headroom,
        ...(datum === undefined ? {} : { datum }),
      });
    const last = pending[pending.length - 1];
    // With a toy-brick region (REQ-047) the Duplo cells cover the whole
    // grid too: they stand in for the rest of it and show the region from
    // afar while its tiles are not loaded.
    if (last && last.name === def.name) last.innerHalfStuds = world.lego ? 0 : world.sizeX / 2;
    return { name: def.name, world, tiled: true, hash };
  }
  return { name: def.name, world: compileMap(def as MapDefinition) };
}

/**
 * Write (or with --check compare) a map as toy-brick tiles (REQ-047):
 * public/maps/<name>/lego/meta.json plus one gzip file per tile.
 */
function writeLegoTiles(source: string, name: string, world: VoxelWorld | null, hash: string): void {
  const dir = `${OUT_DIR}/${name}/lego`;
  if (!world) {
    console.log(`${dir}/ is up to date.`);
    return;
  }
  const files = new Map<string, Uint8Array>();
  files.set('meta.json', Buffer.from(`${JSON.stringify({ ...legoMetaOf(world), hash })}\n`));
  for (const [i, j] of legoTilesOf(world)) {
    files.set(`c${i}_${j}.bin`, gzipSync(encodeLegoTile(world, i, j), { level: 9 }));
  }
  if (check) {
    const present = existsSync(dir) ? readdirSync(dir) : [];
    const stale =
      present.length !== files.size ||
      [...files].some(([f, bytes]) => !existsSync(`${dir}/${f}`) || Buffer.compare(readFileSync(`${dir}/${f}`), bytes) !== 0);
    if (stale) throw new Error(`${dir}/: missing or stale; run npm run map:generate`);
    console.log(`${dir}/ is up to date.`);
    return;
  }
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let bytes = 0;
  for (const [f, data] of files) {
    writeFileSync(`${dir}/${f}`, data);
    bytes += data.length;
  }
  // The single-file form of this map is replaced by the tiles.
  rmSync(`${OUT_DIR}/${name}.gmb`, { force: true });
  console.log(
    `Compiled ${source} -> ${dir}/ (${world.sizeX}x${world.sizeZ}x${world.height} blocks, ` +
      `${files.size - 1} tiles, ${bytes} bytes)`,
  );
}

for (const file of readdirSync('maps').filter((f) => f.endsWith('.yaml')).sort()) {
  const source = `maps/${file}`;
  const { name, world, tiled, hash } = compileSource(source);
  if (tiled) {
    writeLegoTiles(source, name, world, hash!);
    continue;
  }
  if (!world) throw new Error(`${source}: not compiled`);
  // Gzip-compressed; the game unpacks with DecompressionStream.
  const bytes = gzipSync(encodeWorld(world), { level: 9 });
  const outFile = `${OUT_DIR}/${name}.gmb`;
  if (check) {
    let existing: Uint8Array;
    try {
      existing = readFileSync(outFile);
    } catch {
      throw new Error(`${outFile}: missing; run npm run map:generate`);
    }
    if (Buffer.compare(existing, bytes) !== 0) {
      throw new Error(`${outFile}: stale; run npm run map:generate`);
    }
    console.log(`${outFile} is up to date.`);
  } else {
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(outFile, bytes);
    console.log(
      `Compiled ${source} -> ${outFile} ` +
        `(${world.sizeX}x${world.sizeZ}x${world.height} blocks, ` +
        `${bytes.length} bytes)`,
    );
  }
}

/**
 * The water tower in the Duplo surroundings (REQ-075): a round, flat
 * topped block as wide as its tank (11 m) in place of the LoD2 block.
 */
function towerBlock(b: SurroundingsBuilding, t: WaterTowerSite): SurroundingsBuilding {
  const ring: Array<[number, number]> = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * 2 * Math.PI;
    ring.push([t.east + 5.5 * Math.cos(a), t.north + 5.5 * Math.sin(a)]);
  }
  const { p: _roofs, ...rest } = b;
  return { ...rest, r: [ring] };
}

/**
 * Generate the Duplo surroundings tiles, overview and meta file (REQ-038).
 * Skipped when the meta file already names the same source hash.
 */
function generateSurroundings(p: PendingSurroundings): void {
  const dir = `${OUT_DIR}/${p.name}`;
  const metaFile = `${dir}/meta.json`;
  const current = existsSync(metaFile)
    ? (JSON.parse(readFileSync(metaFile, 'utf8')) as SurroundingsMeta)
    : null;
  // The cut-out depends on the compiled toy-brick grid (REQ-047).
  const hash = `${p.hashInput}:${p.innerHalfStuds}`;
  if (current?.hash === hash) {
    console.log(`${dir}/ is up to date.`);
    return;
  }
  if (check) throw new Error(`${dir}/: missing or stale; run npm run map:generate`);
  const read = <T>(f: string): T =>
    JSON.parse(gunzipSync(readFileSync(`maps/${f}`)).toString('utf8')) as T;
  const src = {
    halfStuds: p.def.halfStuds,
    innerHalfStuds: p.innerHalfStuds,
    grid: p.grid,
    features: read<{ features: AreaFeature[] }>(p.def.features).features,
    buildings: read<{ buildings: SurroundingsBuilding[] }>(p.def.buildings).buildings.map((b) =>
      p.tower && b.i === p.tower.replaces ? towerBlock(b, p.tower) : b,
    ),
    toPlates: p.toPlates,
  };
  const gridHalf = ((p.grid.samples - 1) * p.grid.step) / 2;
  if (gridHalf < src.halfStuds * METERS_PER_STUD) {
    throw new Error(`${p.name}: surroundings heights do not cover halfStuds`);
  }
  const started = Date.now();
  // Replace the surroundings files; the toy-brick tiles stay (REQ-047).
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (f !== 'lego' && f !== 'streets.json') rmSync(`${dir}/${f}`, { recursive: true, force: true });
  const index = indexSources(src);
  const n = tilesPerSide(src.halfStuds);
  const overview = createOverview(src.halfStuds);
  const tiles: string[] = [];
  let bytes = 0;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const tile = generateTile(src, index, i, j);
      if (!tile.topId.some((id) => id !== 0)) continue;
      addToOverview(overview, tile, i, j);
      const out = gzipSync(encodeTile(tile), { level: 9 });
      writeFileSync(`${dir}/t${i}_${j}.bin`, out);
      bytes += out.length;
      tiles.push(`${i},${j}`);
    }
  }
  const ov = gzipSync(encodeOverview(overview), { level: 9 });
  writeFileSync(`${dir}/overview.bin`, ov);
  const meta: SurroundingsMeta = {
    halfStuds: src.halfStuds,
    innerHalfStuds: src.innerHalfStuds,
    tilesPerSide: n,
    tiles,
    hash,
  };
  writeFileSync(metaFile, `${JSON.stringify(meta)}\n`);
  console.log(
    `Generated ${dir}/: ${tiles.length} tiles (${bytes} bytes), overview ${ov.length} bytes, ` +
      `${((Date.now() - started) / 1000).toFixed(1)} s`,
  );
}

for (const p of pending) generateSurroundings(p);

// Street names (REQ-072): copied as they are for the game to load.
for (const file of readdirSync('maps').filter((f) => f.endsWith('.yaml')).sort()) {
  const def = parse(readFileSync(`maps/${file}`, 'utf8')) as Partial<AreaDefinition>;
  if (!def?.streets || !def.name) continue;
  const bytes = readFileSync(`maps/${def.streets}`);
  const out = `${OUT_DIR}/${def.name}/streets.json`;
  if (check) {
    if (!existsSync(out) || Buffer.compare(readFileSync(out), bytes) !== 0) {
      throw new Error(`${out}: missing or stale; run npm run map:generate`);
    }
    console.log(`${out} is up to date.`);
  } else {
    mkdirSync(`${OUT_DIR}/${def.name}`, { recursive: true });
    writeFileSync(out, bytes);
    console.log(`Copied maps/${def.streets} -> ${out}`);
  }
}
