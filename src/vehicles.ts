/**
 * What can be driven or ridden (REQ-094, REQ-098): toy cars of many kinds
 * and brick animals, each with its own size, speed and toughness. All
 * numbers are proposed.
 */

import type { Gear } from './gear.ts';

type Rgb = readonly [number, number, number];

export interface VehicleSpec {
  /** German / English name with article, for notes. */
  label: string;
  animal: boolean;
  /** Outer size, studs, and body height without the driver, units. */
  length: number;
  width: number;
  height: number;
  /** Top speed on streets, studs per second (10 are 13 km/h). */
  speed: number;
  acceleration: number;
  /** Axle distance, studs: longer ones need wider bends. */
  wheelbase: number;
  /** How much it takes: 2 lasts through twice the crashes of 1. */
  toughness: number;
  /** Share of the street speed kept on grass and earth. */
  offroad: number;
  /** How often it stands along the streets, against the others. */
  share: number;
  /** What it can do (REQ-101). */
  gear?: Gear;
  /** Fixed colour; the others come in every paint. */
  paint?: Rgb;
}

const car = (s: Omit<VehicleSpec, 'animal'>): VehicleSpec => ({ animal: false, ...s });
const animal = (s: Omit<VehicleSpec, 'animal'>): VehicleSpec => ({ animal: true, ...s });

export const VEHICLES = {
  sport: car({ label: 'Der Sportwagen / the sports car', length: 11, width: 5, height: 3.2, speed: 58, acceleration: 32, wheelbase: 6.4, toughness: 0.8, offroad: 0.6, share: 3 }),
  saloon: car({ label: 'Das Auto / the car', length: 11, width: 5, height: 3.6, speed: 52, acceleration: 26, wheelbase: 6.4, toughness: 1, offroad: 0.65, share: 5 }),
  mini: car({ label: 'Der Kleinwagen / the small car', length: 8, width: 4.4, height: 3.7, speed: 44, acceleration: 28, wheelbase: 4.6, toughness: 0.7, offroad: 0.65, share: 4 }),
  van: car({ label: 'Der Bus / the van', length: 11, width: 5, height: 4.4, speed: 46, acceleration: 22, wheelbase: 6.4, toughness: 1.4, offroad: 0.65, share: 3 }),
  pickup: car({ label: 'Der Pick-up / the pickup', length: 11, width: 5, height: 3.8, speed: 48, acceleration: 24, wheelbase: 6.4, toughness: 1.6, offroad: 0.85, share: 3 }),
  racer: car({ label: 'Der Rennwagen / the racing car', length: 11, width: 5, height: 2.6, speed: 66, acceleration: 40, wheelbase: 7, toughness: 0.5, offroad: 0.5, share: 1.5 }),
  taxi: car({ label: 'Das Taxi / the taxi', length: 11, width: 5, height: 3.6, speed: 52, acceleration: 26, wheelbase: 6.4, toughness: 1, offroad: 0.65, share: 2, paint: [244, 206, 84] }),
  coach: car({ label: 'Der Linienbus / the coach', length: 18, width: 5.6, height: 5.4, speed: 38, acceleration: 15, wheelbase: 10, toughness: 3, offroad: 0.5, share: 1.5 }),
  fire: car({ label: 'Das Feuerwehrauto / the fire engine', length: 16, width: 5.6, height: 5, speed: 46, acceleration: 20, wheelbase: 9, toughness: 3.5, offroad: 0.7, share: 1, gear: 'spray', paint: [206, 28, 30] }),
  police: car({ label: 'Das Polizeiauto / the police car', length: 11, width: 5, height: 3.6, speed: 60, acceleration: 32, wheelbase: 6.4, toughness: 1.3, offroad: 0.7, share: 1, gear: 'balls', paint: [236, 238, 242] }),
  tank: car({ label: 'Der Panzer / the tank', length: 13, width: 6.6, height: 4.4, speed: 30, acceleration: 16, wheelbase: 4, toughness: 8, offroad: 1, share: 0.8, gear: 'shell', paint: [104, 116, 66] }),
  tractor: car({ label: 'Der Traktor / the tractor', length: 9, width: 5.4, height: 4.6, speed: 26, acceleration: 18, wheelbase: 5, toughness: 2.5, offroad: 1, share: 1.5, paint: [44, 128, 52] }),
  horse: animal({ label: 'Das Pferd / the horse', length: 7.6, width: 2.6, height: 4.4, speed: 42, acceleration: 34, wheelbase: 3.4, toughness: 0.9, offroad: 1, share: 3 }),
  cow: animal({ label: 'Die Kuh / the cow', length: 7.4, width: 3.2, height: 4, speed: 26, acceleration: 18, wheelbase: 3.4, toughness: 1.8, offroad: 1, share: 3 }),
  chicken: animal({ label: 'Das Huhn / the chicken', length: 4.6, width: 2.8, height: 3.4, speed: 32, acceleration: 44, wheelbase: 2, toughness: 0.35, offroad: 1, share: 3 }),
} as const satisfies Record<string, VehicleSpec>;

export type VehicleKind = keyof typeof VEHICLES;
export const VEHICLE_KINDS = Object.keys(VEHICLES) as VehicleKind[];

/** Longest vehicle, for searches around a point. */
export const LONGEST = Math.max(...VEHICLE_KINDS.map((k) => VEHICLES[k].length));

/** Colours of the cars, like a toy box. */
export const CAR_PAINTS: readonly Rgb[] = [
  [206, 32, 38],
  [24, 92, 184],
  [244, 184, 20],
  [30, 140, 76],
  [240, 112, 24],
  [112, 60, 158],
  [226, 230, 232],
  [24, 164, 176],
];
/** Coats of horses, cows (their patches) and chickens. */
export const COATS: Partial<Record<VehicleKind, readonly Rgb[]>> = {
  horse: [[134, 78, 40], [92, 56, 36], [214, 190, 150], [60, 58, 62]],
  cow: [[48, 44, 44], [140, 78, 44]],
  chicken: [[244, 242, 236], [176, 98, 48]],
};

/** What stands at the school: a bit of everything (ids 0 and up). */
export const YARD_KINDS: readonly VehicleKind[] = ['sport', 'horse', 'saloon', 'chicken', 'pickup', 'cow', 'mini', 'racer', 'police', 'fire', 'tank'];

/** A kind for a street vehicle by its share, `v` in [0, 1). */
function kindAt(v: number): VehicleKind {
  let left = v * VEHICLE_KINDS.reduce((sum, k) => sum + VEHICLES[k].share, 0);
  for (const k of VEHICLE_KINDS) {
    left -= VEHICLES[k].share;
    if (left < 0) return k;
  }
  return VEHICLE_KINDS[0]!;
}

/** Kind and colour of a vehicle, the same for everyone in a group game. */
export function vehicleLook(id: number): { kind: VehicleKind; spec: VehicleSpec; paint: Rgb } {
  const h = Math.imul(id + 1, 0x9e3779b1) >>> 0;
  const kind = YARD_KINDS[id] ?? kindAt(h / 2 ** 32);
  const spec: VehicleSpec = VEHICLES[kind];
  const paints = COATS[kind] ?? CAR_PAINTS;
  const pick = id < YARD_KINDS.length ? id : h >>> 8;
  return { kind, spec, paint: spec.paint ?? paints[pick % paints.length]! };
}
