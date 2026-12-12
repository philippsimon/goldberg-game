import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { generateRequirementsIndex } from './generate-requirements.ts';

function requirement(id: string, overrides = ''): string {
  return `---
id: ${id}
title: Example requirement
summary: "Short | description [link] <tag>"
status: Proposed
source: Owner request
updated: "2026-12-12"
tags: [planning, multiplayer]
${overrides}---

# Example requirement

## Acceptance criteria

- Observable behavior.
`;
}

async function fixture(t: { after: (cleanup: () => Promise<void>) => void }) {
  const root = await mkdtemp(join(tmpdir(), 'goldberg-requirements-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, 'requirements');
  await mkdir(directory);
  return { directory, output: join(root, 'requirements.md') };
}

test('generates a deterministic, linked, compact index with escaped metadata', async t => {
  const { directory, output } = await fixture(t);
  await writeFile(join(directory, 'REQ-010.md'), requirement('REQ-010'));
  await writeFile(join(directory, 'REQ-002.md'), requirement('REQ-002').replace('status: Proposed', 'status: Confirmed'));
  await writeFile(join(directory, 'REQ-003.md'), requirement('REQ-003').replace('status: Proposed', 'status: Deferred'));
  await writeFile(join(directory, 'REQ-004.md'), requirement('REQ-004').replace('status: Proposed', 'status: Rejected'));
  await generateRequirementsIndex(directory, output);
  const first = await readFile(output, 'utf8');
  assert.ok(first.indexOf('[REQ-002]') < first.indexOf('[REQ-010]'));
  assert.match(first, /\[REQ-002\]\(requirements\/REQ-002\.md\)/);
  assert.match(first, /\| Confirmed \|/);
  assert.match(first, /\| Proposed \|/);
  assert.match(first, /\| Deferred \|/);
  assert.match(first, /\| Rejected \|/);
  assert.match(first, /Short &#124; description &#91;link&#93; &lt;tag&gt;/);
  assert.match(first, /\| planning, multiplayer \|/);
  assert.doesNotMatch(first, /Observable behavior/);
  await generateRequirementsIndex(directory, output);
  assert.equal(await readFile(output, 'utf8'), first);
  await generateRequirementsIndex(directory, output, true);
});

test('check detects stale output without modifying it', async t => {
  const { directory, output } = await fixture(t);
  const file = join(directory, 'REQ-001.md');
  await writeFile(file, requirement('REQ-001'));
  await assert.rejects(generateRequirementsIndex(directory, output, true), { code: 'ENOENT' });
  await generateRequirementsIndex(directory, output);
  const original = await readFile(output, 'utf8');
  await writeFile(file, requirement('REQ-001').replace('Example requirement', 'Changed requirement'));
  await assert.rejects(generateRequirementsIndex(directory, output, true), /index is stale/);
  assert.equal(await readFile(output, 'utf8'), original);
  await generateRequirementsIndex(directory, output);
  await generateRequirementsIndex(directory, output, true);
});

test('rejects invalid frontmatter and preserves existing output', async t => {
  const { directory, output } = await fixture(t);
  const cases: [string, RegExp][] = [
    ['# No frontmatter', /expected YAML frontmatter/],
    [requirement('REQ-001', 'id: REQ-001\n'), /invalid YAML/],
    [requirement('REQ-001').replace('status: Proposed', 'status: Implemented'), /unsupported status/],
    [requirement('REQ-002'), /id must match/],
    [requirement('REQ-001').replace('summary: "Short | description [link] <tag>"', 'summary: ""'), /summary must be/],
    [requirement('REQ-001').replace('source: Owner request\n', ''), /source must be/],
    [requirement('REQ-001').replace('summary: "Short | description [link] <tag>"', 'summary: |\n  Multiple\n  lines'), /summary must be/],
    [requirement('REQ-001').replace('updated: "2026-12-12"', 'updated: "2026-02-30"'), /valid YYYY-MM-DD/],
    [requirement('REQ-001').replace('tags: [planning, multiplayer]', 'tags: [planning, planning]'), /tags must be/],
    [requirement('REQ-001').replace('tags: [planning, multiplayer]', 'tags: [planning, 12]'), /tags must be/],
    [requirement('REQ-001', 'unknown: value\n'), /unknown metadata field/],
  ];
  await writeFile(output, 'previous valid index');
  for (const [content, error] of cases) {
    await writeFile(join(directory, 'REQ-001.md'), content);
    await assert.rejects(generateRequirementsIndex(directory, output), error);
    assert.equal(await readFile(output, 'utf8'), 'previous valid index');
  }
});

test('rejects an empty directory and unexpected Markdown filenames', async t => {
  const { directory, output } = await fixture(t);
  await assert.rejects(generateRequirementsIndex(directory, output), /no requirement files/);
  await writeFile(join(directory, 'requirement.md'), requirement('REQ-001'));
  await assert.rejects(generateRequirementsIndex(directory, output), /unexpected requirement entry/);
});
