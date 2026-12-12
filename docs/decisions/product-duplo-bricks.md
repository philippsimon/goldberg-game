# Editable Duplo bricks of standard sizes

- Status: Accepted (details proposed)
- Date: 2026-12-12
- Owner: Project owner
- Related requirements: REQ-040, REQ-038, REQ-029, REQ-030
- Related plan: [Product](../plans/product.md)
- Approval evidence: Owner request in the project thread on 2026-12-12
  ("the duplo bricks should have the sized 2x2 or 2x4 (in duplo double
  size) like the usual duplo bricks. and allow also to delete and create
  duplo bricks. on a duplo stud lego bricks with minimum 2x2 can be
  stacked"). The details below are proposals by the implementing agent.
- Supersedes / superseded by: Changes the Duplo cell size and the "no
  editing outside the inner area" consequence of
  [Goldberg surroundings in Duplo bricks](product-duplo-surroundings.md).

## Context

The surroundings were a heightfield of 2×2-stud cells, each drawn as a
one-stud Duplo brick, and could not be changed. Duplo bricks are sold
mainly as 2×2 and 2×4 bricks, and real Duplo studs take 2×2 toy bricks.

## Options

1. **4×4-stud cells, editable voxel chunks near the player (chosen):**
   each cell is one 2×2 Duplo brick, pairs of equal cells form 2×4
   bricks. Near the player the Duplo tiles are turned into the same voxel
   chunks as the toy-brick area, with Duplo pieces, so breaking, placing,
   collision and toy bricks on Duplo reuse one engine. Edited chunks are
   kept in memory and written back to the Duplo cells for the far view.
2. Keep 2×2-stud cells and lay 2×2/2×4 bricks over them where heights
   match: rejected, uneven terrain would still need single-stud bricks.
3. Edit the heightfield directly: rejected, it cannot hold toy bricks or
   bricks that overhang.

## Decision and rationale

Option 1. It meets the owner's sizes everywhere and needs no second
editing engine. The coarser grid halves the surroundings' detail (paths
and streams at least 1.46 m wide; a railway track shows as one rail
strip) and makes the tiles smaller.

## Consequences

- Piece footprints are stored in 16 bits per cell (up to 8×8 studs and a
  Duplo flag) instead of 8.
- Edits last for the session only, as in the toy-brick area.
- Duplo bricks are placed only on Duplo bricks or the surroundings'
  ground, not inside the toy-brick area.

## Open questions

- Whether edits should be saved between visits (needs a persistence
  decision).
- Whether Duplo bricks should also be placeable on toy bricks.
