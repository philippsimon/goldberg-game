# Roof shapes from slope bricks

- Status: Accepted (details proposed)
- Date: 2026-12-12
- Owner: Project owner
- Related requirements: REQ-041, REQ-036, REQ-028, REQ-029, REQ-030
- Related plan: [Product](../plans/product.md)
- Approval evidence: Owner request in the project thread on 2026-12-12
  ("pay also attention to the different building parts and types. like
  the different roof types. and also use the special bricks for
  \"schräge\" roofs"). The details below are proposals by the
  implementing agent.
- Supersedes / superseded by: Replaces the "pitched roofs are flattened"
  simplification of [the real Goldberg area](product-real-goldberg-area.md).

## Context

Buildings were stamped as walls with a flat roof slab at the eaves. The
LoD2 data has, for each building part, its roof surfaces as polygons, a
roof type code (flat, shed, gable, hip, mixed, other) and a building use
code. In the area, 298 parts have flat roofs, 192 gable, 106 shed, 3 hip,
168 mixed and 30 other roofs. Toy bricks have slope bricks for roofs.

## Options

1. **Roof surfaces as a height field of slope bricks (chosen):** each
   column takes the height of the roof polygon above it; the top brick is
   a slope brick falling in the polygon's downhill direction (snapped to
   x or z), with the run of one, two or three studs closest to the
   polygon's pitch, and ridge bricks where two slopes meet. All roof
   types come from one rule.
2. One builder per roof type code: rejected, mixed and other roofs (a
   quarter of all parts) would need guesses, and the ridge direction is
   not in the code.
3. Stepped plain bricks: rejected, the owner asked for slope bricks.

## Decision and rationale

Option 1. Slope bricks are new block ids (a roof material, a downhill
direction and the cell's part of the slope) so that the compiled map
tiles carry them without a new tile format, and the piece tiler joins
equal slope cells along the eaves into slope pieces up to four studs
long. The shapes are generic wedges, not copies of a specific product's
elements.

## Consequences

- Hips and valleys are approximated by the slope of whichever surface
  covers the column; there are no corner slope bricks.
- Very steep roof parts (mansard) become plain bricks below a slope
  brick.
- Building use codes are grouped into a few colour groups; the grouping
  is a proposal.
- Slope bricks block movement like full bricks; the player climbs a roof
  as stairs.

## Open questions

- Answered on 2026-12-12: buildings keep coming in reviewed steps, now
  five per step, nearest to the school first (REQ-036).
- Duplo slope bricks for the surroundings (proposed follow-up).

## Amendment 2026-12-12: real parts only

The owner asked on 2026-12-12 to "only allow slopes like they officially
exist" and to check every brick and plate against a parts catalogue page
(REQ-042). The invented slopes of the first version (no top stud row,
a 22° pitch) are replaced by the real slope and ridge bricks of the
[parts list](../parts.md): 45°, 25° (called 33° elsewhere) and 18°
slopes with a row of studs on top, 45° and 25° ridge bricks. Roofs are
built as courses of these pieces. The invented Duplo slope is removed
until a real Duplo roof piece is modelled.

## Amendment 2026-12-12: one angle per building and an overhang

Owner requests in the project thread on 2026-12-12: "for slope roofs the
roof normally hangs one brick over the wall." and "decide for a roof for
an angle for the building and try to stay as much with it so no weird
looking roofs get created."

- Each building gets one slope brick angle (45°, 25° or 18°), the one
  closest to the area-weighted pitch of all its sloped LoD2 roof
  surfaces. Every surface keeps its eaves and downhill direction and
  rises at that angle, so the ridge height may differ from the LoD2
  ridge. Rejected: the closest pitch per column or per surface, which
  mixed angles on one roof.
- The roof extends one stud past the walls on every side, laid only
  where nothing else stands.
- Where two faces meet over a single middle column, the course below
  the ridge starts with its own stud row instead of sharing the other
  face's, so no plain bricks appear next to the ridge.
