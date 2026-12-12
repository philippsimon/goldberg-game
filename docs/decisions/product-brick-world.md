# Brick-toy world and toy-brick voxel dimensions

- Status: Accepted (direction); details Proposed
- Date: 2026-12-12
- Owner: Project owner
- Related requirements: REQ-012 (replaced), REQ-026, REQ-027, REQ-028, REQ-013,
  REQ-017, REQ-020, REQ-022, REQ-023, REQ-024
- Related plan: [Product evaluation](../plans/product.md)
- Approval evidence: Owner message on 2026-12-12: "a change in the
  requirements. it should look more like a lego world. and the voxels should
  be like the dimensions in Lego. the characters later should have also the
  dimensions of original lego figures." The voxel unit, world scale, export
  handling, and branding approach below were proposed the same day and are
  awaiting the owner's answer.
- Supersedes / superseded by: Replaces the visual direction of REQ-012.

## Context

The game used cubic, Minecraft-like 1 m voxels. The owner now wants a
toy-brick look with brick dimensions and minifigure-scale characters.
Toy-brick geometry (sources fetched 2026-12-12): stud pitch 8 mm, brick
height 9.6 mm, plate height 3.2 mm (three plates per brick), stud height
about 1.7 mm ([BrickLink](https://www.bricklink.com/help.asp?helpID=261),
[LUGNET FAQ](https://news.lugnet.com/faq/?n=684)). A classic minifigure is
about 4 bricks, roughly 40 mm, tall ([Brick Architect](https://brickarchitect.com/scale/)).
The minifigure shape is a registered EU trademark upheld by the EU General
Court in 2015 ([press release](https://curia.europa.eu/jcms/jcms/P_160056/fr))
and 2023 ([IPKat](https://ipkitten.blogspot.com/2023/12/general-court-maintains-validity-of.html?m=0)).

## Options

- **Voxel = 1×1 brick, real-size campus at minifigure scale (proposed):**
  bricks read clearly, layer count stays moderate, and buildings have
  believable proportions next to figures.
- **Voxel = 1×1 plate:** finer vertical detail (plates, slopes later) but
  three times the layers and meshing work.
- **Keep today's block counts:** least work, but a figure four bricks tall
  would reach a building's shoulders and the campus would look miniature.

## Decision and rationale

Direction accepted by the owner: brick-toy look, brick voxel dimensions,
minifigure-scale characters. Proposed implementation: brick voxels
(width : height = 5 : 6) with studs rendered on exposed tops; the map is
still authored in meters and the compiler converts to studs and bricks
(1 stud ≈ 0.365 m, 1 brick ≈ 0.44 m, from 1.75 m = 4 bricks). No LEGO name,
logo, or copied textures; an original figure design with minifigure
proportions.

### Update 2026-12-12: plates

The owner asked for plates (a third of a brick high) for grass, streets, and
the playground, over two gravel-grey or earth plates (REQ-028). This settles
the voxel-unit question: the grid's layer is one plate (0.4 stud units);
brick materials always fill three aligned plate layers and are removed as a
whole, while plate materials fill one layer. Walls start on the ground at a
brick-aligned height, so the alignment holds for the generated map.

## Consequences

- Rendering, collision, ray casting, map compilation, and tests must handle
  a non-cubic voxel.
- About 2.7× more voxels per axis; studs add geometry, so tablet
  performance needs measuring (REQ-016).
- Bedrock export becomes a resampling problem; it stays planned but parked.
- Branding and figure-shape risks need qualified review before release.

## Verification and review

- Typecheck, unit tests, map check, and build pass; a browser smoke test
  shows studded brick terrain and buildings at the new scale.
- Owner reviews the look and answers the proposed details.

## Open questions

- Real-size campus? Keep Bedrock export planned? (Brick or plate: both,
  answered by REQ-028.)
- Who reviews the branding and figure-shape question before release?
