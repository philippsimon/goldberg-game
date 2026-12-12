/**
 * Compile every map source in maps/*.yaml into the compact binary the
 * game loads (REQ-022). A source with `type: area` is a real-area map
 * (REQ-036) built from the height grid and feature files next to it.
 * Usage: npm run map:generate [-- --check]
 * --check verifies the compiled output is up to date without writing.
 */

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { parse } from 'yaml';

import {
  type AreaBuilding,
  type AreaFeature,
  compileArea,
  decodeHeights,
} from '../src/map/area.ts';
import { encodeWorld } from '../src/map/binary.ts';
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
  buildings?: string[];
}

function compileSource(source: string): { name: string; world: VoxelWorld } {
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
      for (const id of def.buildings) {
        const parts = all.filter((b) => b.id === id || b.id.startsWith(`${id}#`));
        if (parts.length === 0) throw new Error(`${source}: unknown building ${id}`);
        buildings = buildings.concat(parts);
      }
    }
    return {
      name: def.name,
      world: compileArea({
        name: def.name,
        halfSize: data.halfSize,
        samples: grid.samples,
        heights: grid.heights,
        features: data.features,
        buildings,
        depth: def.depth,
        headroom: def.headroom,
      }),
    };
  }
  return { name: def.name, world: compileMap(def as MapDefinition) };
}

for (const file of readdirSync('maps').filter((f) => f.endsWith('.yaml')).sort()) {
  const source = `maps/${file}`;
  const { name, world } = compileSource(source);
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
