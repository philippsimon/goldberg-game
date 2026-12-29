/**
 * What CI has to check for a pull request (REQ-105): only what its changed
 * files can break. Prints lines for GITHUB_OUTPUT. Needs no installed
 * packages, so that a change of the docs is through in seconds.
 *
 *   node scripts/ci-scope.ts HEAD^1   # changes since this commit
 *   node scripts/ci-scope.ts          # check everything
 */

import { execFileSync } from 'node:child_process';
import { existsSync, globSync } from 'node:fs';

import { sourceFiles } from './source-files.ts';

export interface Scope {
  /** Type check; any code needs it. */
  code: boolean;
  /** Test files to run. */
  tests: string[];
  /** Build the game and play it in a browser; takes minutes. */
  play: boolean;
  /** Check the index of requirements. */
  requirements: boolean;
}

/** All tests, as `npm test` runs them. */
const TESTS = globSync(['src/**/*.test.ts', 'scripts/**/*.test.ts']).sort();

/** Tests of this selection itself: they look at the imports of all code. */
const SELECTION_TESTS = ['scripts/ci-scope.test.ts', 'scripts/source-files.test.ts'];

/** What the browser test runs, except the server: that has its own tests. */
const PLAYED = ['src/main.ts', 'scripts/build-map.ts', 'scripts/smoke.ts', 'vite.config.ts'];

const EVERYTHING: Scope = { code: true, tests: TESTS, play: true, requirements: true };

/** Files that no check here reads: docs, and workflows other than CI. */
function unchecked(file: string): boolean {
  if (file.startsWith('.github/')) return file !== '.github/workflows/ci.yml';
  return file.startsWith('docs/') || file.endsWith('.md') || file === 'LICENSE';
}

/** The code a test covers: its imports and the file it is named after. */
function coveredBy(test: string): string[] {
  const subject = test.replace('.test.ts', '.ts');
  return [...sourceFiles(test), ...(existsSync(subject) ? sourceFiles(subject) : [])];
}

/** What to check after `changed` files; unknown kinds check everything. */
export function scopeOf(changed: string[]): Scope {
  const files = changed.filter((f) => !unchecked(f));
  if (files.some((f) => !f.endsWith('.ts'))) return EVERYTHING;

  const touches = (sources: string[]): boolean => sources.some((f) => files.includes(f));
  const code = files.length > 0;
  return {
    code,
    tests: TESTS.filter((t) => code && (SELECTION_TESTS.includes(t) || touches(coveredBy(t)))),
    play: touches(PLAYED.flatMap(sourceFiles)),
    requirements:
      changed.some((f) => f.startsWith('docs/requirements')) || touches(sourceFiles('scripts/generate-requirements.ts')),
  };
}

/** A package file's content without the game's own version. */
export function withoutVersion(json: string): string {
  const data = JSON.parse(json) as { version?: string; packages?: Record<string, { version?: string }> };
  delete data.version;
  delete data.packages?.['']?.version;
  return JSON.stringify(data);
}

const git = (...args: string[]): string => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });

/** Files changed since `base`; a raised version alone does not count. */
function changedSince(base: string): string[] {
  const files = git('diff', '--name-only', '--no-renames', base, 'HEAD').split('\n').filter(Boolean);
  return files.filter(
    (f) =>
      !['package.json', 'package-lock.json'].includes(f) ||
      withoutVersion(git('show', `${base}:${f}`)) !== withoutVersion(git('show', `HEAD:${f}`)),
  );
}

if (import.meta.main) {
  const base = process.argv[2];
  const scope = base ? scopeOf(changedSince(base)) : EVERYTHING;
  for (const [name, value] of Object.entries(scope)) {
    console.log(`${name}=${Array.isArray(value) ? value.join(' ') : value}`);
  }
}
