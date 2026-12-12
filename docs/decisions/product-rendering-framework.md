# Browser rendering framework selection

- Status: Accepted
- Date: 2026-12-12
- Owner: Project owner
- Related requirements: REQ-012, REQ-014, REQ-015, REQ-016
- Related plan: [Product evaluation](../plans/product.md)
- Approval evidence: Owner's clarification on 2026-12-12: "babylon.js is fine".
  Acceptance covers the framework selection only, not a pinned package release,
  graphics baseline, performance targets, or implementation start.
- Supersedes / superseded by: None

## Context

The game needs Minecraft-like block rendering in a TypeScript browser application
and broad tablet compatibility. Bedrock LevelDB compatibility is a separate codec
concern. Babylon.js is now owner-approved. The audience is modern tablets; an
exact device matrix and graphics baseline remain to be defined.

## Options considered before owner approval

- **Babylon.js:** typed game-engine facilities and custom meshes; good starting
  fit with less game integration work. Limit imports and expensive rendering
  features; it is not automatically faster or Bedrock-compatible.
- **Three.js:** direct, flexible rendering with more explicit game/input/collision
  integration. Strong alternative for a team experienced with its geometry APIs.
- **PlayCanvas engine:** viable game-engine alternative without requiring the
  hosted editor. Verify current release, backend requirements, and workflow fit.
- Deferring selection until equivalent-scene measurements was an alternative;
  the owner instead approved Babylon.js. Reconsideration requires a new decision.

## Decision and rationale

Select **Babylon.js** following explicit owner approval. Modular TypeScript
packages, **WebGL2 as the proposed baseline**, and no mandatory WebGPU path remain
implementation recommendations. Its balance of typed APIs and game-oriented
facilities informed the recommendation accepted by the owner.
The comparison is preliminary; no live sources or releases were checked in this
restricted planning session and no framework was installed.

Do not promise WebGL1 support. If the approved tablet matrix requires it, verify
the selected release's capabilities and revisit this proposal. A graphics API
feature check does not certify tablet performance.

## Consequences

All candidates still require custom chunk meshing, material/state mapping,
multiplayer integration, accessible touch controls, and a verified Bedrock codec.
Runtime world data must remain independent of scene objects.
Possible integration convenience is traded against engine feature weight; measure
download size, frame behavior, and memory rather than assume a winner.

## Verification and review

Before implementation, verify current documentation/licensing for pinned releases,
confirm the device matrix, and approve the benchmark in
[the product plan](../plans/product.md#7-verification-proposal).
Any prototype or comparative benchmark is a later explicitly authorized task.
Record device-specific evidence; none exists yet.

## Open questions

- Which modern tablets, OS/browser versions, and performance budgets are required?
- Which Babylon.js release and graphics baseline will be pinned after verification?
- Does the team have framework expertise that changes integration costs?
