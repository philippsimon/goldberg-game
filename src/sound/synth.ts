/** Plays the sounds of src/sound/effects.ts with the Web Audio API (REQ-106). */

import type { Effect, Loop, NoisePart, Part, TonePart } from './effects.ts';
import type { Heard } from './hearing.ts';

/** Seconds a sound takes to come and go, so that nothing clicks. */
const FADE = 0.008;
/** How quickly a running loop follows changes, seconds. */
const GLIDE = 0.06;
/** `exponentialRampToValueAtTime` cannot reach zero. */
const SILENT = 0.0001;

/** Two seconds of noise, used by every sound with noise in it. */
export function createNoise(ctx: BaseAudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function noiseSource(ctx: BaseAudioContext, buffer: AudioBuffer): AudioBufferSourceNode {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  return source;
}

function filterNode(ctx: BaseAudioContext, type: BiquadFilterType, hz: number): BiquadFilterNode {
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = hz;
  return filter;
}

/** Volume and side of a sound, connected to `out`. */
function output(ctx: BaseAudioContext, out: AudioNode, heard: Heard): { gain: GainNode; pan: StereoPannerNode } {
  const gain = ctx.createGain();
  gain.gain.value = heard.gain;
  const pan = ctx.createStereoPanner();
  pan.pan.value = heard.pan;
  gain.connect(pan).connect(out);
  return { gain, pan };
}

function toneSource(ctx: BaseAudioContext, part: TonePart, start: number): { source: OscillatorNode; end: AudioNode } {
  const source = ctx.createOscillator();
  source.type = part.wave;
  source.frequency.setValueAtTime(part.from, start);
  source.frequency.exponentialRampToValueAtTime(part.to, start + part.length);
  if (part.tremble) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = part.tremble.rate;
    const depth = ctx.createGain();
    depth.gain.value = part.tremble.cents;
    lfo.connect(depth).connect(source.detune);
    lfo.start(start);
    lfo.stop(start + part.length);
  }
  return { source, end: part.lowpass ? source.connect(filterNode(ctx, 'lowpass', part.lowpass)) : source };
}

function noisePartSource(ctx: BaseAudioContext, noise: AudioBuffer, part: NoisePart, start: number): { source: AudioBufferSourceNode; end: AudioNode } {
  const source = noiseSource(ctx, noise);
  const filter = filterNode(ctx, part.filter, part.from);
  filter.frequency.setValueAtTime(part.from, start);
  filter.frequency.exponentialRampToValueAtTime(part.to, start + part.length);
  return { source, end: source.connect(filter) };
}

/** Length of an effect, seconds. */
export function effectLength(parts: readonly Part[]): number {
  return Math.max(...parts.map((p) => p.at + p.length));
}

/** Play an effect once at time `when`. */
export function playEffect(ctx: BaseAudioContext, out: AudioNode, noise: AudioBuffer, effect: Effect, heard: Heard, when: number): void {
  const { gain, pan } = output(ctx, out, heard);
  for (const part of effect.parts) {
    const start = when + part.at;
    const { source, end } = part.kind === 'tone' ? toneSource(ctx, part, start) : noisePartSource(ctx, noise, part, start);
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(SILENT, start);
    envelope.gain.exponentialRampToValueAtTime(part.level, start + FADE);
    envelope.gain.setValueAtTime(part.level, start + FADE + (part.length - FADE) * (part.hold ?? 0));
    envelope.gain.exponentialRampToValueAtTime(SILENT, start + part.length);
    end.connect(envelope).connect(gain);
    source.start(start);
    source.stop(start + part.length);
  }
  // Nothing of it stays connected once it is over.
  const over = ctx.createConstantSource();
  over.onended = () => pan.disconnect();
  over.start(when);
  over.stop(when + effectLength(effect.parts) + FADE);
}

/** A loop that is sounding: follow its place and pitch, then stop it. */
export class RunningLoop {
  private readonly gain: GainNode;
  private readonly pan: StereoPannerNode;
  private readonly tones: Array<{ source: OscillatorNode; ratio: number }> = [];
  private readonly sources: AudioScheduledSourceNode[] = [];

  constructor(
    private readonly ctx: BaseAudioContext,
    out: AudioNode,
    noise: AudioBuffer,
    private readonly loop: Loop,
  ) {
    ({ gain: this.gain, pan: this.pan } = output(ctx, out, { gain: 0, pan: 0 }));
    const lowpass = filterNode(ctx, 'lowpass', loop.lowpass);
    lowpass.connect(this.gain);
    const add = (source: AudioScheduledSourceNode, end: AudioNode, level: number): void => {
      const g = ctx.createGain();
      g.gain.value = level;
      end.connect(g).connect(lowpass);
      this.sources.push(source);
    };
    for (const { wave, ratio, level } of loop.tones) {
      const source = ctx.createOscillator();
      source.type = wave;
      source.frequency.value = loop.hz * ratio;
      this.tones.push({ source, ratio });
      add(source, source, level);
    }
    if (loop.noise) {
      const source = noiseSource(ctx, noise);
      add(source, source.connect(filterNode(ctx, loop.noise.filter, loop.noise.hz)), loop.noise.level);
    }
    if (loop.sway) this.addSway(loop.sway);
    for (const source of this.sources) source.start();
  }

  private addSway(sway: NonNullable<Loop['sway']>): void {
    const lfo = this.ctx.createOscillator();
    lfo.type = 'square';
    lfo.frequency.value = sway.rate;
    const depth = this.ctx.createGain();
    depth.gain.value = sway.cents;
    lfo.connect(depth);
    for (const { source } of this.tones) depth.connect(source.detune);
    this.sources.push(lfo);
  }

  follow(heard: Heard, hz: number): void {
    const now = this.ctx.currentTime;
    this.gain.gain.setTargetAtTime(heard.gain * this.loop.level, now, GLIDE);
    this.pan.pan.setTargetAtTime(heard.pan, now, GLIDE);
    for (const { source, ratio } of this.tones) source.frequency.setTargetAtTime(hz * ratio, now, GLIDE);
  }

  stop(): void {
    const now = this.ctx.currentTime;
    this.gain.gain.setTargetAtTime(0, now, GLIDE);
    for (const source of this.sources) source.stop(now + GLIDE * 6);
    this.sources[0]!.onended = () => this.pan.disconnect();
  }
}
