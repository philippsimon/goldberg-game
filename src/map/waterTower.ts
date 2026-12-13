/**
 * The Goldberg water tower (REQ-075), the area's landmark, built from
 * toy bricks instead of its rough LoD2 block: a round shaft with a door
 * and a spiral staircase inside, a cup-shaped water tank on top, the
 * former restaurant floor with a ring of clear glass bricks (REQ-076),
 * and above it a terrace with a railing under a round roof on posts, a
 * small dome and antennas.
 *
 * Proportions follow the owner's photo and the article's 51 m height
 * (de.wikipedia.org "Goldbergturm (Sindelfingen)", read 2026-12-13);
 * the shaft's 5 m width comes from its OpenStreetMap outline. Measures
 * are in studs (sideways) and brick rows of PLATES_PER_BRICK plates.
 */

import { BLOCK_IDS } from './blocks.ts';
import { getBlock, setBlock, type VoxelWorld } from './model.ts';
import { PLATES_PER_BRICK as P } from './scale.ts';

/** Brick rows above the floor (row 0 stands on the ground). */
export const TOWER = {
  /** Shaft rows 0 .. shaftTop - 1 (31.5 m). */
  shaftTop: 72,
  /** Rounded underside of the tank, then the tank, then a band. */
  tankTop: 97,
  /** The restaurant floor's walking surface (row of its first air). */
  restaurant: 99,
  /** The terrace's walking surface, the top of the stairs. */
  terrace: 106,
  /** The round roof over the terrace. */
  roof: 112,
  /** Steps in one turn of the spiral staircase, one brick up each. */
  stepsPerTurn: 12,
} as const;

/** Studs from the centre cell within which the tower stands (REQ-079). */
export const TOWER_REACH = 16;

/** Whether column (x, z) lies within the tower's reach (REQ-079). */
export function inTowerReach(t: { x: number; z: number }, x: number, z: number): boolean {
  return Math.hypot(x - t.x, z - t.z) <= TOWER_REACH;
}

/** Radii in studs, measured between cell centres. */
const SHAFT_R = 7.5;
const SHAFT_IN = 6.4;
const COLUMN_R = 1.5;
const BOWL_R = 15;
/** Underside rows 72..76 widen from the shaft to the tank. */
const UNDERSIDE = [9, 10.5, 12, 13, 13.6];
/** Doors are 5 bricks high, above the 4-brick figure (REQ-027). */
const DOOR_ROWS = 5;

/**
 * The water room inside the tank (REQ-083): its floor row (the tank's
 * first row above the underside), water in the rows up to WATER_TOP - 1,
 * about half its height, and a wooden gallery round the shaft at
 * WATER_TOP, reached by a doorway from the stairs. Steps lead out of the
 * water up to the gallery.
 */
export const TANK_ROOM = {
  floor: TOWER.shaftTop + UNDERSIDE.length,
  waterTop: TOWER.shaftTop + UNDERSIDE.length + 10,
  /** The gallery's outer radius; the steps out of the water lie beyond. */
  gallery: 10,
  steps: 12.5,
} as const;
/** Angle of one step out of the water, radians (14 degrees). */
const WATER_STEP = (14 / 180) * Math.PI;

/**
 * Stair step (1 ..) whose top is at row `n` for a cell at angle `a`
 * (radians) in the given turn, measured from the start angle.
 */
export function stepAt(a: number, start: number, turn: number): number {
  const f = (((a - start) / (2 * Math.PI)) % 1 + 1) % 1;
  return turn * TOWER.stepsPerTurn + Math.floor(f * TOWER.stepsPerTurn) + 1;
}

/** Angle of the sector holding step `n`, its middle. */
export function stepAngle(n: number, start: number): number {
  const k = (n - 1) % TOWER.stepsPerTurn;
  return start + ((k + 0.5) / TOWER.stepsPerTurn) * 2 * Math.PI;
}

/**
 * Build the tower around the cell (cx, cz) on the floor layer `base`
 * (a multiple of PLATES_PER_BRICK); the door faces angle `door`
 * (radians, 0 = east, -π/2 = south).
 */
export function stampWaterTower(
  world: VoxelWorld,
  cx: number,
  cz: number,
  base: number,
  door = -Math.PI / 2,
): void {
  const { shaftTop, tankTop, restaurant, terrace, roof, stepsPerTurn } = TOWER;
  const ids = BLOCK_IDS;
  const brick = (x: number, row: number, z: number, id: number) => {
    for (let p = 0; p < P; p++) setBlock(world, x, base + row * P + p, z, id);
  };
  // The staircase starts just past the door, so the door opens under the
  // last steps of the first turn.
  const start = door + (25 / 180) * Math.PI;
  const lastStep = terrace;
  const { floor, waterTop } = TANK_ROOM;
  const exits = [
    { step: waterTop + 1, from: waterTop + 1 },
    { step: restaurant, from: restaurant },
    { step: terrace, from: terrace },
  ];
  const reach = Math.ceil(BOWL_R + 1);
  for (let dz = -reach; dz <= reach; dz++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const d = Math.hypot(dx, dz);
      if (d > BOWL_R + 0.6) continue;
      const x = cx + dx;
      const z = cz + dz;
      const a = Math.atan2(dz, dx);
      // Twelve beige ribs between the white tank panels, as on the photo.
      const rib = Math.abs((((a / (2 * Math.PI)) * 12 + 120) % 1) - 0.5) > 0.42;
      // Doorways: 3 studs wide, measured across the door's direction.
      const across = (angle: number) => Math.abs(-dx * Math.sin(angle) + dz * Math.cos(angle)) <= 1.5;
      const along = (angle: number) => dx * Math.cos(angle) + dz * Math.sin(angle) > 0;
      const inDoor = (angle: number) => across(angle) && along(angle);
      if (d <= SHAFT_R) {
        // Level the ground under the shaft and in front of the door.
        let top = world.height;
        while (top > 0 && getBlock(world, x, top - 1, z) === ids.air) top--;
        for (let y = top; y < base - 1; y++) setBlock(world, x, y, z, ids.gravel);
        setBlock(world, x, base - 1, z, ids.paved);
      }
      for (let row = 0; row <= roof + 4; row++) {
        let id: number | null = null;
        const tube = d > SHAFT_IN && d <= SHAFT_R;
        const inside = d <= SHAFT_IN;
        if (inside && d <= COLUMN_R && row < terrace) {
          id = ids.concrete; // Centre column of the spiral staircase.
        } else if (inside && row < terrace) {
          // A step's brick lies one row under its top.
          id = ids.air;
          for (let turn = 0; turn * stepsPerTurn < lastStep; turn++) {
            const n = stepAt(a, start, turn);
            if (n <= lastStep && row === n - 1) id = ids.wood;
          }
          // A landing at the terrace over the stair's last sectors.
          if (row === terrace - 1 && stepAt(a, start, Math.floor((terrace - 1) / stepsPerTurn)) > terrace) {
            id = ids.wood;
          }
        } else if (inside && row < roof) {
          id = ids.air;
        } else if (tube && row < roof) {
          // The shaft's wall, with a door at the bottom and doorways onto
          // the restaurant floor and the terrace.
          id = ids.wall;
          if (row < DOOR_ROWS && inDoor(door)) id = ids.air;
          for (const e of exits) {
            if (row >= e.from && row < e.from + DOOR_ROWS && inDoor(stepAngle(e.step, start))) id = ids.air;
          }
          // Small windows up the shaft (the photo's dark slits).
          if (row < shaftTop && row % 12 === 8 && inDoor(door + Math.PI)) id = ids.glass;
        } else if (row < shaftTop) {
          continue;
        } else if (row < tankTop) {
          // Rounded underside, then the tank with ribs and panels.
          const u = row - shaftTop;
          const r = u < UNDERSIDE.length ? UNDERSIDE[u]! : BOWL_R - 1 + (u - UNDERSIDE.length) / 20;
          if (d > r) continue;
          id = d > r - 1 ? (u < UNDERSIDE.length || rib ? ids.wall : ids.snowtile) : ids.concrete;
          if (row > floor && d <= r - 1) {
            // The water room (REQ-083): half full, a gallery at the water
            // line, and steps up out of the water opposite the doorway.
            const k = Math.floor(((((a - stepAngle(waterTop + 1, start) - Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / WATER_STEP) + 1;
            if (row === waterTop && d <= TANK_ROOM.gallery) id = ids.wood;
            else if (d > TANK_ROOM.gallery && d <= TANK_ROOM.steps && k <= waterTop - floor && row <= floor + k) id = ids.wall;
            else id = row < waterTop ? ids.water : ids.air;
          }
        } else if (row < restaurant) {
          // A band, then the restaurant's floor.
          id = d <= BOWL_R ? ids.wall : null;
          if (row === restaurant - 1 && d <= BOWL_R - 1 && !tube) id = ids.tile;
        } else if (row < terrace - 1) {
          // The restaurant: a ring of windows between a sill and a lintel.
          if (d <= BOWL_R - 1) id = ids.air;
          else if (d <= BOWL_R) {
            const mullion = Math.abs(((a / (2 * Math.PI)) * 24 + 240) % 1 - 0.5) > 0.45;
            id = row === restaurant || row === terrace - 2 || mullion ? ids.wall : ids.glass;
          }
        } else if (row === terrace - 1) {
          // The restaurant's ceiling and the terrace floor.
          id = d <= BOWL_R + 0.5 ? (d <= BOWL_R - 1 ? ids.tile : ids.wall) : null;
        } else if (row < roof) {
          // The terrace: a railing three bricks high, as even a running
          // jump (REQ-081) clears only two,
          // posts holding the roof (clear of the stair door), the rest open.
          const post = d > 9.6 && d <= 11 && Math.abs(((((a - stepAngle(terrace, start)) / (2 * Math.PI)) * 8 + 80.5) % 1) - 0.5) > 0.44;
          if (d > BOWL_R - 0.5 && d <= BOWL_R + 0.5) {
            id = row === terrace ? ids.wall : row <= terrace + 2 ? ids.glass : ids.air;
          } else if (post) id = ids.wall;
          else id = ids.air;
        } else if (row === roof) {
          id = d <= 12.5 ? ids.concrete : ids.air;
        } else {
          // A small dome on the roof.
          const domeR = [8.5, 5.5, 2.6][row - roof - 1] ?? -1;
          id = d <= domeR ? ids.wall : null;
        }
        if (id !== null) brick(x, row, z, id);
      }
    }
  }
  // Antennas on the dome.
  const masts: Array<[number, number, number]> = [
    [0, 0, 14],
    [2, -1, 8],
    [-2, 1, 6],
  ];
  for (const [dx, dz, rows] of masts) {
    for (let r = 0; r < rows; r++) brick(cx + dx, roof + 4 + r, cz + dz, ids.concrete);
  }
}
