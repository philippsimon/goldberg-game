/**
 * Toy-brick dimensions and world scale (REQ-026/REQ-027).
 *
 * World units: 1 unit = 1 stud pitch (8 mm on a real toy brick). The grid's
 * voxel is a 1x1 plate: 1 unit wide and deep, PLATE_HEIGHT units high
 * (3.2 mm). A 1x1 brick (9.6 mm) fills PLATES_PER_BRICK aligned layers.
 * A figure 4 bricks tall represents a person of PERSON_HEIGHT_M, which
 * fixes how real-world meters map to studs and bricks.
 */

/** Brick height in stud units (9.6 mm / 8 mm). */
export const BRICK_HEIGHT = 1.2;

/** Plates stacked per brick (REQ-028). */
export const PLATES_PER_BRICK = 3;

/** Plate height in stud units (3.2 mm / 8 mm); one grid layer. */
export const PLATE_HEIGHT = BRICK_HEIGHT / PLATES_PER_BRICK;

/** Stud diameter in stud units (4.8 mm / 8 mm). */
export const STUD_DIAMETER = 0.6;

/** Stud height in stud units (1.7 mm / 8 mm). */
export const STUD_HEIGHT = 0.2125;

/** A classic toy figure is about 4 bricks tall (without a head stud). */
export const FIGURE_HEIGHT_BRICKS = 4;

/** Real-world height the figure stands for (proposed scale). */
export const PERSON_HEIGHT_M = 1.75;

/** Real-world meters per world unit (one stud). */
export const METERS_PER_STUD =
  PERSON_HEIGHT_M / (FIGURE_HEIGHT_BRICKS * BRICK_HEIGHT);

/** Real-world meters per brick layer. */
export const METERS_PER_BRICK = METERS_PER_STUD * BRICK_HEIGHT;

/** Whole studs covering a real-world length. */
export function metersToStuds(m: number): number {
  return Math.round(m / METERS_PER_STUD);
}

/** Whole brick layers covering a real-world height. */
export function metersToBricks(m: number): number {
  return Math.round(m / METERS_PER_BRICK);
}
