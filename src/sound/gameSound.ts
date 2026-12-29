/**
 * The game's sound (REQ-106): plays effects and loops where they happen
 * and can be muted. Browsers allow sound only after a tap or key press,
 * so everything before that stays silent.
 */

import { EFFECTS, type EffectName, type Loop, LOOPS, type LoopName } from './effects.ts';
import { type Heard, hearing, type Listener, Pauses, type Place } from './hearing.ts';
import { createNoise, effectLength, playEffect, RunningLoop } from './synth.ts';

const VOLUME = 0.6;
/** Most effects at the same time, so big crashes stay smooth on tablets. */
const MAX_EFFECTS = 20;
/** Seconds a loop goes on after it was last asked for. */
const LOOP_GRACE = 0.25;
/** At the player: not placed anywhere in the world. */
const HERE: Heard = { gain: 1, pan: 0 };

/** The part of the sound that things in the game use. */
export interface Sounds {
  /** Play an effect at a place, or without one right at the player. */
  play(name: EffectName, at?: Place, options?: { key?: string; pause?: number }): void;
  /** Keep a loop sounding; call it again and again while it lasts. */
  sustain(key: string, name: LoopName, at: Place, hz?: number): void;
}

interface Audio {
  ctx: AudioContext;
  out: AudioNode;
  noise: AudioBuffer;
}

export class GameSound implements Sounds {
  /** How often each sound started, for the browser test. */
  readonly started: Partial<Record<EffectName | LoopName, number>> = {};
  private audio: Audio | null = null;
  private listener: Listener = { x: 0, z: 0, yaw: 0 };
  private readonly pauses = new Pauses();
  private readonly loops = new Map<string, { running: RunningLoop; left: number }>();
  /** End times of the effects sounding now. */
  private ends: number[] = [];

  constructor(private muted: boolean) {
    // Also later: phones stop the sound after a call or a locked screen.
    for (const type of ['pointerup', 'keydown'] as const) window.addEventListener(type, () => this.wake(), true);
    document.addEventListener('visibilitychange', () => this.applyState());
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.wake();
  }

  /** Once a frame: where the player is, and loops that are over stop. */
  update(dt: number, listener: Listener): void {
    this.listener = listener;
    for (const [key, loop] of this.loops) {
      loop.left -= dt;
      if (loop.left > 0) continue;
      loop.running.stop();
      this.loops.delete(key);
    }
  }

  play(name: EffectName, at?: Place, options: { key?: string; pause?: number } = {}): void {
    const audio = this.playing();
    const heard = at ? hearing(this.listener, at) : HERE;
    if (!audio || !heard) return;
    const { ctx, out, noise } = audio;
    const now = ctx.currentTime;
    this.ends = this.ends.filter((end) => end > now);
    const effect = EFFECTS[name];
    if (this.ends.length >= MAX_EFFECTS || !this.pauses.take(options.key ?? name, now, options.pause ?? effect.pause)) return;
    playEffect(ctx, out, noise, effect, heard, now);
    this.ends.push(now + effectLength(effect.parts));
    this.count(name);
  }

  sustain(key: string, name: LoopName, at: Place, hz?: number): void {
    const audio = this.playing();
    const heard = hearing(this.listener, at);
    if (!audio || !heard) return;
    const spec: Loop = LOOPS[name];
    let loop = this.loops.get(key);
    if (!loop) {
      loop = { running: new RunningLoop(audio.ctx, audio.out, audio.noise, spec), left: 0 };
      this.loops.set(key, loop);
      this.count(name);
    }
    loop.left = LOOP_GRACE;
    loop.running.follow(heard, hz ?? spec.hz);
  }

  private count(name: EffectName | LoopName): void {
    this.started[name] = (this.started[name] ?? 0) + 1;
  }

  /** The audio when sound can be heard now. */
  private playing(): Audio | null {
    return !this.muted && this.audio?.ctx.state === 'running' ? this.audio : null;
  }

  private wake(): void {
    if (!this.audio && !this.muted) this.audio = createAudio();
    this.applyState();
  }

  /** Muted or in the background the whole audio rests. */
  private applyState(): void {
    const ctx = this.audio?.ctx;
    if (!ctx) return;
    const change = this.muted || document.hidden ? ctx.suspend() : ctx.resume();
    // Refused without a tap: the next one tries again.
    change.catch(() => undefined);
  }
}

/** Null on browsers without Web Audio: the game is then silent. */
function createAudio(): Audio | null {
  try {
    const ctx = new AudioContext();
    return { ctx, out: createMaster(ctx), noise: createNoise(ctx) };
  } catch {
    return null;
  }
}

/** Overall volume; many sounds at once are held back instead of crackling. */
export function createMaster(ctx: BaseAudioContext): AudioNode {
  const volume = ctx.createGain();
  volume.gain.value = VOLUME;
  volume.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
  return volume;
}
