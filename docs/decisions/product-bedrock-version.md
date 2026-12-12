# Bedrock export target-version proposal

- Status: Superseded
- Date: 2026-12-12
- Owner: Project owner
- Related requirements: REQ-013, REQ-017, REQ-018
- Related plan: [Version evaluation](../plans/product.md#bedrock-target-version-evaluation)
- Approval evidence: The owner requested a version evaluation; no exact release
  has been recommended from verified current evidence or approved.
- Supersedes / superseded by: superseded by [No Minecraft Bedrock export](product-no-minecraft-export.md) (2026-12-12)

## Context

The planned exporter targets modern tablets and a small building/landscape
palette. A Bedrock release number must agree with actual world metadata,
chunk/subchunk representation, and block palette/state encoding.
The request favors common use and ease of implementation, but those criteria
are not equivalent.

## Options

- **Current stable:** proposed default for relevance to current installations;
  verify the exact release, writer support, and independently loadable fixture.
  "Latest" alone is not evidence of highest adoption or easiest encoding.
- **Maintained older stable:** consider only with explicit installation needs
  and a demonstrably simpler verified exporter. May introduce upgrade behavior
  and reduce usefulness to current users.
- **Legacy release for format simplicity:** not recommended solely for fewer
  records or states; old format compatibility is not a modern-tablet strategy.
- **Preview/beta:** not recommended as the initial target due to format and
  availability instability.

## Proposed decision and rationale

Prefer **one current stable Bedrock release at exporter implementation start**,
provided a minimal writer can generate an independently verified fixture for
the approved subset. Pin its exact release in a later evidence-backed decision.
Do not guess a version number or claim market share without current evidence.

Keep exporter scope narrow instead of supporting many historical encodings:
one approved dimension, palette, and world extent; only required metadata.
This reduces implementation scope without asserting that a particular release
has the simplest binary format.

## Consequences

No exact version is selected yet. Export remains planned and unimplemented.
A standard LevelDB binding is insufficient evidence of Bedrock compatibility.
Future releases and automatic world upgrades are not compatibility guarantees.

## Verification and review

The execution-capable architecture role should verify official current release
notes and support information, current world-format references, maintained
writer/codec support, licensing, and independent fixture feasibility.
If reliable release-level adoption data is unavailable, record that limitation
and justify selection using stable availability and testability instead.
Record actual results and seek owner approval before pinning the target.

## Open questions

- Which exact current stable release and maintained writer can be verified?
- Is any older version actually required by intended installations?
- What metadata, dimension, packaging, and states must the minimal writer produce?
