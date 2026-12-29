/** Engines, hooves, horns and animal voices (REQ-106). */

import { VEHICLES, type VehicleKind, vehicleLook } from '../vehicles.ts';
import type { EffectName, LoopName } from './effects.ts';
import type { Sounds } from './gameSound.ts';
import type { Place } from './hearing.ts';

/** Engine pitch (Hz) standing still: big ones hum deeper. */
const IDLE_HZ = 65;
const DEEP_IDLE_HZ = 42;
const DEEP: readonly VehicleKind[] = ['coach', 'fire', 'tank', 'tractor'];
/** At top speed the pitch is this many times higher. */
const TOP_PITCH = 3;
/** Studs between two steps of an animal. */
const STRIDE = 5;
/** Slower animals (studs per second) make no steps. */
const STANDING = 1;
/** Seconds between two calls of an animal standing around, on average. */
const CALL_EVERY = 25;

const VOICES: Partial<Record<VehicleKind, EffectName>> = { horse: 'neigh', cow: 'moo', chicken: 'cluck' };
const HORNS: Partial<Record<VehicleKind, LoopName>> = {
  fire: 'siren',
  police: 'siren',
  coach: 'bigHorn',
  tank: 'bigHorn',
  tractor: 'bigHorn',
  van: 'bigHorn',
};

export interface Moving extends Place {
  id: number;
  /** Studs per second, negative backwards. */
  speed: number;
}

/** Pitch of an engine at this speed. */
export function engineHz(kind: VehicleKind, speed: number): number {
  const share = Math.min(1, Math.abs(speed) / VEHICLES[kind].speed);
  return (DEEP.includes(kind) ? DEEP_IDLE_HZ : IDLE_HZ) * (1 + (TOP_PITCH - 1) * share);
}

export class VehicleSounds {
  constructor(
    private readonly sounds: Sounds,
    private readonly random: () => number = Math.random,
  ) {}

  /** A vehicle with a driver: call every frame. */
  drive(v: Moving): void {
    const { kind, spec } = vehicleLook(v.id);
    if (!spec.animal) {
      this.sounds.sustain(`engine${v.id}`, 'engine', v, engineHz(kind, v.speed));
      return;
    }
    const pace = Math.abs(v.speed);
    if (pace < STANDING) return;
    this.sounds.play(kind === 'chicken' ? 'patter' : 'hoof', v, { key: `step${v.id}`, pause: Math.max(0.1, STRIDE / pace) });
  }

  /** Its horn, siren or voice: call every frame while it is held. */
  horn(v: Place & { id: number }): void {
    const { kind } = vehicleLook(v.id);
    const voice = VOICES[kind];
    if (voice) this.sounds.play(voice, v, { key: `voice${v.id}` });
    else this.sounds.sustain(`horn${v.id}`, HORNS[kind] ?? 'horn', v);
  }

  /** A fire engine's water: call every frame while it sprays. */
  jet(v: Place & { id: number }): void {
    this.sounds.sustain(`jet${v.id}`, 'jet', v);
  }

  /** Animals standing around call now and then. */
  idle(parked: ReadonlyArray<Place & { id: number }>, dt: number): void {
    for (const p of parked) {
      if (vehicleLook(p.id).spec.animal && this.random() < dt / CALL_EVERY) this.horn(p);
    }
  }
}
