/**
 * Compile the YAML map source into the compact binary the game loads.
 * Usage: npm run map:generate [-- --check]
 * --check verifies the compiled output is up to date without writing.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parse } from 'yaml';

import { encodeWorld } from '../src/map/binary.ts';
import { compileMap, type MapDefinition } from '../src/map/compile.ts';

const SOURCE = 'maps/goldberg.yaml';
const OUT_DIR = 'public/maps';

const def = parse(readFileSync(SOURCE, 'utf8')) as MapDefinition;
if (!def || typeof def.name !== 'string' || !/^[a-z0-9-]+$/.test(def.name)) {
  throw new Error(`${SOURCE}: map needs a kebab-case name`);
}
const world = compileMap(def);
const bytes = encodeWorld(world);
const outFile = `${OUT_DIR}/${def.name}.gmb`;

if (process.argv.includes('--check')) {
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
    `Compiled ${SOURCE} -> ${outFile} ` +
      `(${world.sizeX}x${world.sizeZ}x${world.height} blocks, ` +
      `${bytes.length} bytes)`,
  );
}
