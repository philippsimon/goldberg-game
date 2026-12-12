# First-version implementation start and toolchain

- Status: Accepted
- Date: 2026-12-12
- Owner: Project owner
- Related requirements: REQ-012, REQ-015, REQ-016, REQ-019
- Related plan: [Product evaluation](../plans/product.md)
- Approval evidence: Owner's request on 2026-12-12: "create a first version. the
  first version should be only a static single player game. create a first map
  which is flat and the user can walk around with w a s d and turn his head with
  the mouse." This authorizes implementation of exactly that scope.
- Supersedes / superseded by: Narrows the implementation freeze in
  [Planning before implementation](planning-first.md) for this scope only.

## Context

Planning-first froze application implementation until explicit owner
authorization. The owner has now authorized a bounded first version: a static
single-player browser game with one flat map, WASD walking, and mouse look.
Babylon.js is already the accepted rendering framework; the coordinator verified
`@babylonjs/core` 9.39.0 (Apache-2.0, bundled TypeScript declarations) on
2026-12-12.

## Options

- **Vite + TypeScript + `@babylonjs/core` (selected):** smallest standard
  browser toolchain; dev server, production build, and no server component.
- **No bundler (CDN script):** fewer dependencies, but loses TypeScript
  integration and contradicts the Babylon.js guidance against production CDN use.
- **Larger scaffold (framework/UI stack, workers, codecs):** rejected; nothing
  in the first-version scope needs it.

## Decision and rationale

Implement the first version with **Vite** (dev dependency) and
**`@babylonjs/core` pinned to 9.39.0**, the release verified on 2026-12-12.
This is the initial release pin foreseen by the product plan; changing it
requires a normal dependency update, not a new framework decision. The game
remains fully client-side: no backend, accounts, persistence, telemetry, or
third-party asset downloads. All textures are generated procedurally in code
(original assets, nothing copied from Minecraft).

## Consequences

- The repository is no longer documentation-only; AGENTS.md is updated so the
  documentation-only rule applies to scope beyond this authorization.
- Multiplayer, touch controls, tablets, export, genre, and palette decisions
  remain open; this version must not be read as approving them.
- Keyboard/mouse-only controls temporarily ignore the tablet/touch direction of
  REQ-016; that work remains planned, not dropped.

## Verification and review

- `npm run typecheck`, `npm test` (includes world-bounds unit tests), and a
  production `vite build` must pass.
- Manual smoke test: scene renders, pointer lock engages on click, WASD moves at
  constant eye height, mouse rotates the view, map bounds clamp movement.
- No tablet, performance, or device claims are made from this version.

## Open questions

- Which devices/benchmarks gate the next iteration (REQ-015/REQ-016)?
- When to introduce the first non-flat map and the approved material palette.
