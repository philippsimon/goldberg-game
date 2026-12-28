# Decision records

Use decision records for material choices such as genre, identity, communication,
state authority, persistence, technology stack, hosting, or real-world asset use.
Routine task steps do not need a record.

## Current records

- [Planning before implementation](planning-first.md) - Accepted from the
  owner's request. Narrowed on 2026-12-12 by the first-version authorization.
- [First-version implementation start and toolchain](first-version-implementation.md) -
  Accepted: static single-player flat-map walkabout (REQ-019) with Vite and
  `@babylonjs/core` 9.39.0.
- [Second iteration: gravity, jumping, and block breaking](second-iteration-physics-and-breaking.md) -
  Accepted: player physics, in-session block breaking, and chunked meshes
  (REQ-024, REQ-025).
- [Editable Duplo bricks of standard sizes](product-duplo-bricks.md) -
  Accepted, details proposed: 2×2 and 2×4 Duplo bricks on 4×4-stud cells,
  removable and placeable near the player, toy bricks of 2×2 or more on
  Duplo studs (REQ-040).
- [Roof shapes from slope bricks](product-roof-shapes.md) - Accepted,
  details proposed: roofs from the LoD2 roof surfaces as slope and ridge
  bricks, building parts with their own heights, colours by building use
  (REQ-041).
- [Goldberg surroundings in Duplo bricks](product-duplo-surroundings.md) -
  Accepted: 8 km × 8 km, Duplo-size bricks outside the 300 m area, tiled
  heightfield loaded near the player (REQ-038).
- [Real Goldberg area from open data](product-real-goldberg-area.md) -
  Accepted: LGL heights and OpenStreetMap surfaces, 600 m area at figure
  scale, chunk storage and distance levels (REQ-036, REQ-037).
- [Whole Goldberg in toy bricks, streamed in tiles](product-whole-goldberg-tiles.md) -
  Approved: toy bricks inside the A81, Böblinger Straße, Neckarstraße and
  Mahdentalstraße, Duplo outside, toy-brick map loaded in tiles near the
  player (REQ-047).
- [Goldberg game setting](product-goldberg-setting.md) - Accepted: the game
  is only the Goldberg game, with no references to a real institution (REQ-003).
- [GitHub Pages test site](delivery-github-pages-test-site.md) - Accepted
  workflow (REQ-033); publishing waits for the owner's push.
- [Brick-toy world](product-brick-world.md) - Accepted direction, details
  proposed: toy-brick look and voxel dimensions, minifigure scale
  (REQ-026, REQ-027); replaces the Minecraft-like look of REQ-012.
- [Browser rendering framework](product-rendering-framework.md) - Accepted:
  Babylon.js approved by the owner; release/device verification remains pending.
- [Local WebSocket test server](multiplayer-local-test-server.md) -
  Accepted: multiplayer is tested with a small Node.js WebSocket server
  without new packages, data in memory only (REQ-060).
- [Render free plan for the multiplayer test server](multiplayer-render-test-hosting.md) -
  Accepted: the test server runs on Render's free plan for tests over the
  internet with the Pages copy (REQ-084); real use still needs review.
- [Released and pre-release version on one site](delivery-pre-release.md) -
  Proposed: `main` is the pre-release version under `/preview/`, a tag is
  the released one (REQ-102).
- [No Minecraft Bedrock export](product-no-minecraft-export.md) - Accepted:
  the owner dropped the export on 2026-12-12; the game stays with toy
  bricks (REQ-013, REQ-017, REQ-018 rejected).
- [Bedrock world subset](product-bedrock-subset.md) - Superseded by the
  decision above.
- [Bedrock target version](product-bedrock-version.md) - Superseded by the
  decision above.

TypeScript and browser rendering are explicit owner requirements.
Babylon.js and modern-tablet scope are owner-approved. The Bedrock export
was dropped on 2026-12-12.

## Convention

- Copy [the template](template.md) into a descriptively named Markdown file.
  Specialist filenames use the area prefixes defined in
  [the planning guide](../plans/README.md), for example
  `multiplayer-state-authority.md`.
- Use `Proposed`, `Accepted`, `Rejected`, or `Superseded`.
- Include context, options, rationale, consequences, requirement links,
  validation implications, and unresolved questions.
- Record explicit owner approval evidence before changing to `Accepted`.
  Recommendations and agent-generated text are not approval evidence.
- Preserve accepted history. A changed decision gets a new record linking the
  superseded one; do not silently rewrite its rationale.
- Product Planner maintains this index when integrating specialist proposals.
  Plans must also link their decision proposals so unindexed drafts are visible.
