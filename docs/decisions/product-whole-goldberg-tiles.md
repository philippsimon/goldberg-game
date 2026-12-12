# Whole Goldberg in toy bricks, streamed in tiles

- Status: Approved
- Date: 2026-12-12
- Owner: Product owner
- Related requirements: REQ-047, REQ-036, REQ-037, REQ-038, REQ-040
- Related plan: [Product evaluation](../plans/product.md)
- Approval evidence: Owner messages on 2026-12-12: "alle gebäude auf dem
  Goldberg (eingeschlossen durch die A81, der Böblinger Str.,
  Neckarstraße und Mahdentalstraße) sollen mit Lego Steinen gebaut
  werden", "Die Gebäude außerhalb des Goldberg mit Duplo", and, after the
  options below were presented, "ich möchte den ganzen Goldberg".
- Supersedes / superseded by: None

## Context

The toy-brick area was a 600 m square around the school, loaded as one
map file and held completely in memory (about 30 MB of blocks, about
90 MB with piece shapes). The Goldberg bounded by the four roads covers
about 2 km², five to six times as much. A test compile of a 2 km square
failed (out of array space after more than 4 GB); in the browser the
rectangle around the roads would need roughly 500 MB, too much for
tablets (measured and estimated by the coordinator, 2026-12-12).

## Options

1. **Grow the square moderately (about 900 m):** quick, same format, but
   does not cover the Goldberg.
2. **One big map file:** simple loading, but too much memory and a long
   download; ruled out by the measurement above.
3. **Tiles streamed near the player (chosen):** the toy-brick region is a
   set of chunks inside the road boundary, stored in tile files and
   loaded only around the player; far away the Duplo surroundings'
   overview draws everything; chunks outside the boundary are Duplo.

## Proposed decision and rationale

Option 3. It keeps memory bounded by the view distances instead of the
area size and reuses the Duplo surroundings' tiling, loading and Duplo
chunks for everything outside the boundary.

## Consequences

- Larger refactor of map format, loading, physics bounds and rendering,
  done in reviewable steps; the player waits briefly where tiles are not
  loaded yet (as in the surroundings today).
- Edits stay in memory for changed chunks only (not saved, as before).
- The area data and the surroundings are imported again around a new
  centre; the player still starts at the school.

## Verification and review

Load time, memory and frame rate measured in the preview build; the
owner reviews screenshots after each step.

## Open questions

- Tile size and load radius (proposed: 16 x 16 chunks, loaded within the
  middle distance).
