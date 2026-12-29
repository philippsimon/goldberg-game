/**
 * The code a script runs (REQ-104): its own file and everything it
 * imports from this repository, so that results can be kept until one of
 * these files changes. Imports of types alone do not run and are left out.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const IMPORT = /^(?:import|export)\s+(?!type\b)[^;]*?from\s+'(\.[^']+)';/gm;

/** Paths of the script at `entry` and its imports, sorted. */
export function sourceFiles(entry: string): string[] {
  const found = new Set<string>();
  const visit = (file: string): void => {
    if (found.has(file)) return;
    found.add(file);
    for (const [, path] of readFileSync(file, 'utf8').matchAll(IMPORT)) visit(join(dirname(file), path!));
  };
  visit(entry);
  return [...found].sort();
}
