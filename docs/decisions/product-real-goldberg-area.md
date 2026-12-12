# Real Goldberg area from open data

- Status: Accepted
- Date: 2026-12-12
- Owner: Project owner
- Related requirements: REQ-036, REQ-037, REQ-003, REQ-026
- Related plan: [Product](../plans/product.md)
- Approval evidence: Owner requests in the project thread on 2026-12-12
  (rebuild about 300 m around the site; terrain first; then at most two
  buildings per reviewed step; "option a"; distant elements as Duplo-size
  bricks or bigger boxes). The owner had asked for Google and Bing sources;
  the open-data substitution was explained before "option a" was given.
- Supersedes / superseded by: Replaces the hand-made approximation map of
  REQ-020/REQ-021 once step 1 is reviewed.

## Context

The owner wants the real surroundings rebuilt. Google Maps Platform
policies (Map Tiles API policies, Photorealistic 3D Tiles FAQ, checked
2026-12-12) forbid tracing features or reading elevations from their
imagery and 3D tiles; Bing Maps has similar restrictions. At figure scale
a 600 m square is about 1,650 × 1,650 studs with about 39 m of relief
(measured from DGM1), far beyond the dense voxel grid used so far.

## Options

1. **Open data (chosen):** LGL DGM1 heights and OpenStreetMap surfaces;
   both allow derived works with attribution. LGL also publishes LoD2
   building models usable for later building steps.
2. Tracing Google/Bing imagery: rejected (terms of use).
3. Scale options: (A, chosen) full area at figure scale with a new storage
   and distance-level renderer; (B) smaller area first; (C) coarser scale.

## Decision and rationale

Use open data, the full 600 m area at figure scale, chunk-window storage
and distance levels (REQ-037). The map source stores coordinates, not the
name of any institution (REQ-003).

## Consequences

- Engine work comes before the first terrain result.
- Attribution must be shown in the game and README.
- Real layouts become part of a public test page (REQ-033); the owner
  requested this area explicitly.

## Centre point

The owner picked the site with a map pin on 2026-12-12. The map is
centred on that site's grounds at 48.6989 N, 9.0130 E (taken from
OpenStreetMap); the map source stores only these coordinates.
