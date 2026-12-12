# Goldberg surroundings in Duplo bricks

- Status: Accepted
- Date: 2026-12-12
- Owner: Project owner
- Related requirements: REQ-038, REQ-036, REQ-037
- Related plan: [Product](../plans/product.md)
- Approval evidence: Owner request in the project thread on 2026-12-12
  ("erhöhe den Radius auf 4 km. die gebäude wie gehabt nur im 300m Radius
  mit Lego Steinen. danach soll alles mit Duplo Steinen modelliert
  werden."). The plan below was posted in the thread the same day.
- Supersedes / superseded by: Extends the area of REQ-036.

## Context

8 km × 8 km at figure scale is about 22,000 × 22,000 studs, roughly 180
times the 600 m area. Even at Duplo resolution (2 × 2 studs) that is 121
million cells: far too much to hold in a phone's memory or to send at
once.

## Options

1. **Tiled Duplo heightfield (chosen):** per Duplo cell a terrain height,
   a building height and a surface block, stored in tiles generated at
   build time; the game loads tiles near the player and a coarse overview
   for the far view.
2. Voxel chunks like the inner area: rejected, several gigabytes.
3. A smaller radius or coarser cells: rejected, the owner asked for 4 km
   in Duplo bricks.

## Decision and rationale

Option 1. Terrain steps in the Duplo area are one Duplo brick, so the
player steps up one Duplo brick automatically there (proposed). Outside
buildings are solid blocks. The open-data sources grow the repository
by an estimated 50 to 100 MB; the generated tiles grow the test site by
a similar amount.

## Consequences

- Breaking and placing stay limited to the inner area for now.
- Building and map generation take longer; the outer tiles are skipped
  when their sources did not change.

## Open questions

- Whether outer buildings should show window bands or roof shapes.
- Whether the repository size is acceptable long term (Git LFS or
  downloading data during the build are alternatives).
