/**
 * What the game sounds like (REQ-106), as plain data: every sound is made
 * from a few tones and bits of noise, so there are no sound files to load
 * or to license. src/sound/synth.ts plays them. All numbers are proposed.
 */

/** A tone gliding from one pitch (Hz) to another. */
export interface TonePart {
  kind: 'tone';
  wave: OscillatorType;
  from: number;
  to: number;
  /** Start and length, seconds. */
  at: number;
  length: number;
  /** Loudness, 0 to 1. */
  level: number;
  /** Share of the length at full loudness before it fades; 0 is a knock. */
  hold?: number;
  /** Trembling: times a second, and how far in cents. */
  tremble?: { rate: number; cents: number };
  /** Cuts off everything brighter than this (Hz). */
  lowpass?: number;
}

/** Noise through a filter gliding from one frequency (Hz) to another. */
export interface NoisePart {
  kind: 'noise';
  filter: 'lowpass' | 'bandpass' | 'highpass';
  from: number;
  to: number;
  at: number;
  length: number;
  level: number;
  hold?: number;
}

export type Part = TonePart | NoisePart;

/** A short sound that ends by itself. */
export interface Effect {
  /** Seconds before the same sound may start again. */
  pause: number;
  parts: readonly Part[];
}

const tone = (wave: OscillatorType, from: number, to: number, at: number, length: number, level: number, more: Pick<TonePart, 'hold' | 'tremble' | 'lowpass'> = {}): TonePart => ({
  kind: 'tone', wave, from, to, at, length, level, ...more,
});
const noise = (filter: NoisePart['filter'], from: number, to: number, at: number, length: number, level: number, hold = 0): NoisePart => ({
  kind: 'noise', filter, from, to, at, length, level, hold,
});
/** Plastic bricks knocking against each other, one click after the other. */
const clatter = (count: number, spacing: number, level: number): TonePart[] =>
  Array.from({ length: count }, (_, i) => {
    const hz = 1500 + ((i * 617) % 1300);
    return tone('triangle', hz, hz * 0.7, i * spacing, 0.05, level * (1 - (0.7 * i) / count));
  });

export const EFFECTS = {
  throw: { pause: 0.08, parts: [noise('bandpass', 500, 1500, 0, 0.2, 0.7, 0.3)] },
  splash: { pause: 0.08, parts: [noise('lowpass', 2600, 500, 0, 0.4, 0.8, 0.15), tone('sine', 420, 900, 0.05, 0.09, 0.2), tone('sine', 560, 1200, 0.15, 0.08, 0.14)] },
  snow: { pause: 0.08, parts: [noise('lowpass', 1300, 300, 0, 0.2, 1, 0.2)] },
  shot: { pause: 0.2, parts: [tone('sine', 150, 45, 0, 0.35, 0.8), noise('lowpass', 900, 150, 0, 0.3, 0.6)] },
  blast: { pause: 0.15, parts: [tone('sine', 110, 35, 0, 0.5, 0.8), noise('lowpass', 700, 90, 0, 0.55, 0.7), ...clatter(9, 0.06, 0.3)] },
  brick: { pause: 0.05, parts: clatter(3, 0.035, 0.45) },
  place: { pause: 0.05, parts: [tone('triangle', 900, 700, 0, 0.04, 0.45), tone('triangle', 1700, 1500, 0.03, 0.04, 0.3)] },
  tree: { pause: 0.2, parts: [noise('bandpass', 900, 350, 0, 0.7, 0.8, 0.3), ...clatter(6, 0.08, 0.3)] },
  crash: { pause: 0.25, parts: [tone('sine', 170, 60, 0, 0.2, 0.7), noise('lowpass', 1800, 300, 0, 0.25, 0.5), ...clatter(4, 0.05, 0.3)] },
  wreck: { pause: 0.3, parts: [tone('sine', 140, 50, 0, 0.3, 0.7), ...clatter(18, 0.055, 0.45)] },
  crumble: { pause: 0.2, parts: [noise('bandpass', 1900, 900, 0, 0.09, 0.9, 0.3), noise('bandpass', 1500, 700, 0.1, 0.11, 0.8, 0.3), noise('bandpass', 1100, 500, 0.23, 0.15, 0.7, 0.3)] },
  caught: { pause: 1, parts: [tone('triangle', 520, 180, 0, 0.45, 0.4, { hold: 0.5, tremble: { rate: 14, cents: 120 } })] },
  point: { pause: 0.1, parts: [tone('sine', 880, 880, 0, 0.1, 0.3), tone('sine', 1320, 1320, 0.08, 0.18, 0.3)] },
  fanfare: {
    pause: 1,
    parts: [523, 659, 784, 1047].map((hz, i) => tone('triangle', hz, hz, i * 0.14, i === 3 ? 0.6 : 0.16, 0.45, { hold: 0.5 })),
  },
  hoof: { pause: 0.1, parts: [tone('sine', 480, 260, 0, 0.05, 0.4), noise('bandpass', 1100, 700, 0, 0.04, 0.35)] },
  patter: { pause: 0.08, parts: [noise('bandpass', 2400, 1800, 0, 0.04, 0.8)] },
  moo: {
    pause: 1.4,
    parts: [
      tone('sawtooth', 125, 165, 0, 0.36, 0.35, { hold: 0.8, lowpass: 900 }),
      tone('sawtooth', 165, 110, 0.32, 0.95, 0.45, { hold: 0.65, lowpass: 1100, tremble: { rate: 5, cents: 25 } }),
    ],
  },
  neigh: {
    pause: 1.4,
    parts: [
      tone('sawtooth', 620, 1050, 0, 0.2, 0.25, { hold: 0.8, lowpass: 2200, tremble: { rate: 13, cents: 130 } }),
      tone('sawtooth', 1050, 420, 0.18, 0.8, 0.3, { hold: 0.6, lowpass: 2000, tremble: { rate: 12, cents: 220 } }),
    ],
  },
  cluck: {
    pause: 0.9,
    parts: [0, 0.16, 0.32].map((at) => tone('square', 520, 780, at, 0.08, 0.22, { hold: 0.4, lowpass: 1800 })).concat(tone('square', 620, 1150, 0.5, 0.22, 0.26, { hold: 0.5, lowpass: 2200 })),
  },
} as const satisfies Record<string, Effect>;

export type EffectName = keyof typeof EFFECTS;

/** A sound that goes on for as long as something lasts. */
export interface Loop {
  /** Pitch, unless the caller gives one; the tones are multiples of it. */
  hz: number;
  level: number;
  lowpass: number;
  tones: ReadonlyArray<{ wave: OscillatorType; ratio: number; level: number }>;
  noise?: { filter: NoisePart['filter']; hz: number; level: number };
  /** Two-tone horn: changes a second, and how far up and down in cents. */
  sway?: { rate: number; cents: number };
}

export const LOOPS = {
  engine: {
    // Tablet speakers play little below 200 Hz: the overtones carry it.
    hz: 65,
    level: 0.22,
    lowpass: 900,
    tones: [
      { wave: 'sawtooth', ratio: 1, level: 0.6 },
      { wave: 'square', ratio: 0.5, level: 0.4 },
    ],
  },
  jet: { hz: 0, level: 0.3, lowpass: 6000, tones: [], noise: { filter: 'bandpass', hz: 2200, level: 1 } },
  horn: {
    hz: 415,
    level: 0.28,
    lowpass: 2200,
    tones: [
      { wave: 'square', ratio: 1, level: 0.4 },
      { wave: 'square', ratio: 1.25, level: 0.4 },
    ],
  },
  bigHorn: {
    hz: 185,
    level: 0.4,
    lowpass: 1200,
    tones: [
      { wave: 'sawtooth', ratio: 1, level: 0.5 },
      { wave: 'sawtooth', ratio: 1.26, level: 0.4 },
    ],
  },
  // "Tatütata": about a fourth between the two tones.
  siren: { hz: 507, level: 0.28, lowpass: 2400, tones: [{ wave: 'square', ratio: 1, level: 0.6 }], sway: { rate: 0.9, cents: 249 } },
} as const satisfies Record<string, Loop>;

export type LoopName = keyof typeof LOOPS;
