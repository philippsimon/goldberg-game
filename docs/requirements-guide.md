# Requirement authoring

## Select relevant requirements

Read [the generated index](requirements.md) first. Use titles, short descriptions,
statuses, and tags to select relevant files in [requirements/](requirements).
Read their full text before planning or editing. The index does not replace
acceptance criteria or approval evidence.

## Source of truth and ownership

Product Planner maintains individual files and [open questions](open-questions.md).
Specialists submit requirement candidates in their own feature plans.
The generated index is committed for quick access but must not be hand-edited.

`Confirmed` means explicitly requested or approved, not implemented. `Proposed`
requires approval. `Deferred` is intentionally outside current scope. `Rejected`
records an option the owner declined. Preserve IDs and source/approval evidence
when updating status; never promote a proposal because another plan depends on it.

## File format

Use exactly one requirement per `docs/requirements/REQ-NNN.md`. Keep filenames
and IDs identical, with at least three digits. Use only the following metadata:

```yaml
---
id: REQ-019
title: Short searchable title
summary: A concise single-line description for requirement selection.
status: Proposed
source: Proposal from the responsible role; awaiting owner approval.
updated: "2026-12-12"
tags: [gameplay, multiplayer]
---
```

All fields are required. Strings must be nonempty and single-line. `updated` is
a quoted valid calendar date (`YYYY-MM-DD`) for the latest requirement edit.
The example ID is illustrative; choose the next unused ID from the individual
files and never reuse an existing ID for a different requirement.
Tags are a nonempty list of unique lowercase kebab-case keywords. Use existing
tags where relevant. Unknown fields, malformed YAML, and filename/ID mismatches
are errors, preventing silent omissions or defaults.

Below the frontmatter, include the requirement statement, observable acceptance
criteria, and relevant plan/decision links. Clearly label proposed criteria and
numeric targets. Record unresolved choices explicitly.

## Generate and verify

From the repository root, with Node.js 22 or newer and npm:

```sh
npm ci
npm run requirements:generate
npm run requirements:check
npm run typecheck
npm test
```

The TypeScript generator runs through tsx. It validates all requirement files
before writing, sorts by numeric ID, and generates only metadata summaries.
It includes all statuses; no requirement is silently excluded by status.
`requirements:check` compares exact generated content without writing it and
fails explicitly on missing or stale output.

Regenerate after adding, updating, or deleting a requirement. Commit individual
files and the regenerated index together. Documentation-only agents hand off to
the execution-capable coordinator to run these commands and commit the task.
Do not grant them execution tools merely for generation. No watcher, live
service, or game application tooling is required.
