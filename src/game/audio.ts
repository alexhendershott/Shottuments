/**
 * Sound — all-original WebAudio synthesis, no audio files (criterion S8).
 *
 * Every creature state gets its own short synthesized cue; each district has
 * an ambient loop built from filtered noise and slow LFOs. An AudioEngine is
 * inert until `unlock()` is called from a user gesture (browser autoplay
 * policy); the shell calls it on the first pointerdown/keydown.
 */

/** Cue names, one per creature state the spec names plus shell events. */
export type SoundCue =
  | 'build' // builder places a brick (build-tick)
  | 'dig' // digger/miner stroke
  | 'bash' // basher stroke
  | 'countdown' // demolition fuse tick
  | 'blast' // detonation
  | 'climb' // climber latches on
  | 'float' // floater opens its umbrella
  | 'rescue' // creature walks into the exit
  | 'death' // creature dies (fall/hazard/drown)
  | 'assign' // job assigned
  | 'uiMove'; // menu/HUD navigation

/** District names for ambience selection. */
export type District = 'gutter' | 'factory' | 'drawer';

/** Envelope helper: quick attack, exponential-ish decay. */
function envGain(
  ctx: AudioContext,
  dest: AudioNode,
  at: number,
  peak: number,
  dur: number,
): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  g.connect(dest);
  return g;
}

/** Filtered white-noise burst (digs, blasts, ambience beds). */
function noiseBurst(
  ctx: AudioContext,
  dest: AudioNode,
  at: number,
  dur: number,
  freq: number,
  q: number,
  peak: number,
): void {
  const len = Math.max(1, Math.ceil(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = q;
  const g = envGain(ctx, dest, at, peak, dur);
  src.connect(filter).connect(g);
  src.start(at);
  src.stop(at + dur);
}

/** Single tone with a pitch glide and envelope. */
function tone(
  ctx: AudioContext,
  dest: AudioNode,
  at: number,
  f0: number,
  f1: number,
  dur: number,
  peak: number,
  type: OscillatorType = 'square',
): void {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, at);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), at + dur);
  const g = envGain(ctx, dest, at, peak, dur);
  osc.connect(g);
  osc.start(at);
  osc.stop(at + dur + 0.05);
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambienceNodes: AudioNode[] = [];
  private muted = false;

  /** Create the context from a user gesture; safe to call repeatedly. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.35;
      this.master.connect(this.ctx.destination);
    } catch {
      // No WebAudio in this browser; the game plays silently.
      this.ctx = null;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.35;
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** Play one creature-state cue. Cheap enough to call every state change. */
  play(cue: SoundCue): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted) return;
    const t = ctx.currentTime;
    switch (cue) {
      case 'build':
        tone(ctx, this.master, t, 620, 660, 0.07, 0.5, 'triangle');
        break;
      case 'dig':
        noiseBurst(ctx, this.master, t, 0.09, 2200, 2.5, 0.45);
        break;
      case 'bash':
        noiseBurst(ctx, this.master, t, 0.12, 900, 1.8, 0.5);
        break;
      case 'countdown':
        tone(ctx, this.master, t, 1180, 1180, 0.05, 0.35, 'square');
        break;
      case 'blast':
        noiseBurst(ctx, this.master, t, 0.5, 120, 0.7, 0.9);
        tone(ctx, this.master, t, 90, 40, 0.45, 0.7, 'sawtooth');
        break;
      case 'climb':
        tone(ctx, this.master, t, 300, 520, 0.12, 0.4, 'triangle');
        break;
      case 'float':
        tone(ctx, this.master, t, 500, 760, 0.16, 0.35, 'sine');
        break;
      case 'rescue':
        tone(ctx, this.master, t, 660, 660, 0.09, 0.4, 'square');
        tone(ctx, this.master, t + 0.1, 880, 880, 0.14, 0.4, 'square');
        break;
      case 'death':
        tone(ctx, this.master, t, 420, 90, 0.3, 0.5, 'sawtooth');
        break;
      case 'assign':
        tone(ctx, this.master, t, 840, 640, 0.08, 0.35, 'triangle');
        break;
      case 'uiMove':
        tone(ctx, this.master, t, 940, 940, 0.04, 0.25, 'square');
        break;
    }
  }

  /**
   * District ambience: a slow filtered-noise bed with a drifting LFO.
   * Called on level start; any previous ambience is torn down first.
   */
  startAmbience(district: District): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    this.stopAmbience();

    const len = ctx.sampleRate * 3;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    // District character: rain hiss, machinery hum, drawer murmur.
    filter.frequency.value = district === 'gutter' ? 4200 : district === 'factory' ? 260 : 1100;
    filter.Q.value = district === 'factory' ? 6 : 1.2;

    const bedGain = ctx.createGain();
    bedGain.gain.value = district === 'factory' ? 0.16 : 0.07;

    // Slow LFO sweeping the filter frequency so the bed breathes.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.1;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = filter.frequency.value * 0.4;
    lfo.connect(lfoGain).connect(filter.frequency);

    src.connect(filter).connect(bedGain).connect(this.master);
    src.start();
    lfo.start();
    this.ambienceNodes = [src, lfo, filter, lfoGain, bedGain];
  }

  stopAmbience(): void {
    for (const node of this.ambienceNodes) {
      if (node instanceof OscillatorNode || node instanceof AudioBufferSourceNode) node.stop();
      node.disconnect();
    }
    this.ambienceNodes = [];
  }
}
