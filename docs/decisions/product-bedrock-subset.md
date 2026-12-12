# Bedrock world subset and interchange boundary

- Status: Superseded
- Date: 2026-12-12
- Owner: Project owner
- Related requirements: REQ-013, REQ-014, REQ-015, REQ-017, REQ-018
- Related plan: [Product compatibility boundary](../plans/product.md#bedrock-compatibility-boundary)
- Approval evidence: The owner confirmed export-only planning on 2026-12-12.
  The detailed subset contract, packaging, codec, and conversion placement
  remain proposed. Export is not implemented.
- Supersedes / superseded by: superseded by [No Minecraft Bedrock export](product-no-minecraft-export.md) (2026-12-12)

## Context

The owner requested Minecraft-compatible maps using a Bedrock LevelDB subset
and linked a map-item format page. Map items and playable 3D world chunks are
different data. Compatibility must not be reduced to a generic database or a
renderer-specific export.

## Options

- **Bedrock world subset:** meets the likely 3D-map intent, but needs a verified
  release-specific LevelDB/chunk/block-state codec and required world metadata.
- **Map-item support only:** useful for map images, but insufficient for importing
  or exporting the world's 3D block geometry.
- **Custom JSON or scene files only:** simpler application storage, but does not
  satisfy the requested Bedrock LevelDB interchange compatibility.

Codec placement options remain browser/WASM, offline conversion, or a server-side
boundary. Compare portability, database encoding support, tablet cost, privacy,
and operational burden before deciding; no conversion library is approved.

## Proposed decision and rationale

Interpret the request as **Bedrock world compatibility**, pending owner
confirmation. Specify one approved release and dimension, a small palette, and
necessary block states. Plan **export only** under
[REQ-017](../requirements/REQ-017.md); application import is outside current scope.
The earlier read-only-import-first suggestion is withdrawn following the owner's
clarification; no importer was implemented.

Use a normalized runtime world view for rendering without presenting it as the
Bedrock interchange format. Unsupported input must yield explicit diagnostics.
Do not mutate original Minecraft world files.

## Consequences

A small gameplay palette does not eliminate versioned block palettes, door states,
required world metadata, or Bedrock's modified LevelDB encoding/compression.
Entities, redstone, inventories, behavior packs, and other gameplay systems are
not automatically included. Excluded gameplay systems may still have metadata
obligations for valid interchange.

Map files can contain sensitive player information. Use synthetic
fixtures and do not assume server upload or publication is authorized.

## Verification and review

Verify the owner's link and the world-format references in
[the product plan](../plans/product.md#2-inputs-and-evidence), then build a fixture
specification for the named release. Verify the planned export
independently. Export compatibility requires opening a separate output
in the selected Bedrock release, not just successfully opening LevelDB.

No format documentation was fetched, codec built, or Minecraft round-trip tested
in this restricted planning task.

## Open questions

- Does "maps" mean playable worlds rather than map-item images?
- Which Bedrock release, dimension, packaging, blocks, and states are required?
- Where may conversion occur, and may any world leave the user's device?
