/**
 * Procedural synthwave / lo-fi music: oscillator pads, bass and arpeggio plus a tiny drum synth, scheduled
 * with a look-ahead timer. Two moods: calm (slow, lo-fi, swung) and chase (fast, four-on-the-floor).
 */
export type MusicMood = 'calm' | 'chase';

interface Chord {
  /** MIDI root of the chord (bass plays an octave below). */
  root: number;
  minor: boolean;
}

interface MoodPlan {
  bpm: number;
  chords: Chord[];
  swing: number;
}

const PLANS: Record<MusicMood, MoodPlan> = {
  calm: {
    bpm: 84,
    swing: 0.12,
    chords: [
      { root: 57, minor: true },
      { root: 53, minor: false },
      { root: 60, minor: false },
      { root: 55, minor: false },
    ],
  },
  chase: {
    bpm: 128,
    swing: 0,
    chords: [
      { root: 57, minor: true },
      { root: 55, minor: false },
      { root: 53, minor: false },
      { root: 55, minor: false },
    ],
  },
};

const LOOKAHEAD_S = 0.18;
const TICK_MS = 30;

function mtof(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

export class MusicGenerator {
  private timer: number | null = null;
  private nextTime = 0;
  private step = 0;
  private bar = 0;
  private mood: MusicMood = 'calm';
  private pendingMood: MusicMood = 'calm';
  private noise: AudioBuffer;

  constructor(
    private readonly ctx: AudioContext,
    private readonly out: AudioNode,
  ) {
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let seed = 1234567;
    for (let i = 0; i < len; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      d[i] = (seed / 4294967296) * 2 - 1;
    }
  }

  /** Begin playback (idempotent). */
  start(): void {
    if (this.timer !== null) return;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), TICK_MS);
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }

  /** Request a mood; it takes effect on the next bar line. */
  setMood(m: MusicMood): void {
    this.pendingMood = m;
  }

  get currentMood(): MusicMood {
    return this.mood;
  }

  private schedule(): void {
    const horizon = this.ctx.currentTime + LOOKAHEAD_S;
    while (this.nextTime < horizon) {
      if (this.step === 0) this.mood = this.pendingMood;
      const plan = PLANS[this.mood];
      const stepDur = 60 / plan.bpm / 4;
      const swung = this.nextTime + (this.step % 2 === 1 ? plan.swing * stepDur : 0);
      this.playStep(plan, this.step, this.bar, swung, stepDur);
      this.nextTime += stepDur;
      this.step++;
      if (this.step >= 16) {
        this.step = 0;
        this.bar++;
      }
    }
  }

  private playStep(plan: MoodPlan, step: number, bar: number, t: number, stepDur: number): void {
    const chord = plan.chords[bar % plan.chords.length]!;
    const tones = [0, chord.minor ? 3 : 4, 7].map((i) => chord.root + i);
    const chase = this.mood === 'chase';

    if (step === 0) this.pad(tones, t, stepDur * 16);
    if (chase) {
      if (step % 4 === 0) this.kick(t, 1);
      if (step === 4 || step === 12) this.clap(t);
      this.hat(t, step % 4 === 2 ? 0.5 : 0.22, step % 4 === 2 ? 0.09 : 0.03);
      if (step % 2 === 0) this.bass(chord.root - 12 + (step % 8 === 6 ? 12 : 0), t, stepDur * 1.6, 'sawtooth', 0.22, 700);
      const arp = tones[[0, 1, 2, 1, 2, 1, 0, 1][step % 8]!]! + 12;
      this.pluck(arp, t, stepDur * 0.9, 'square', 0.05, 2400);
    } else {
      if (step === 0 || step === 10 || (step === 7 && bar % 2 === 1)) this.kick(t, 0.8);
      if (step === 4 || step === 12) this.snare(t, 0.5);
      if (step % 2 === 0) this.hat(t, 0.16 + (step % 4 === 0 ? 0.07 : 0), 0.04);
      if (step === 0 || step === 6 || step === 8 || step === 14) this.bass(chord.root - 12, t, stepDur * 3, 'triangle', 0.3, 420);
      if ([0, 3, 6, 8, 11, 14].includes(step)) {
        const idx = [0, 2, 1, 2, 1, 0][[0, 3, 6, 8, 11, 14].indexOf(step)]!;
        this.pluck(tones[idx]! + 12, t, stepDur * 2.2, 'triangle', 0.07, 1800);
      }
    }
  }

  private env(t: number, attack: number, hold: number, release: number, peak: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setValueAtTime(peak, t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
    return g;
  }

  private voice(type: OscillatorType, freq: number, detuneCents: number, t: number, dur: number): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detuneCents;
    o.start(t);
    o.stop(t + dur);
    return o;
  }

  private pad(tones: number[], t: number, dur: number): void {
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(500, t);
    lp.frequency.linearRampToValueAtTime(1500, t + dur * 0.5);
    lp.frequency.linearRampToValueAtTime(600, t + dur);
    const g = this.env(t, dur * 0.25, dur * 0.4, dur * 0.35, 0.05);
    lp.connect(g).connect(this.out);
    for (const m of tones) {
      for (const detune of [-7, 7]) {
        const o = this.voice('sawtooth', mtof(m), detune, t, dur + 0.5);
        o.connect(lp);
      }
    }
  }

  private bass(midi: number, t: number, dur: number, type: OscillatorType, peak: number, cutoff: number): void {
    const o = this.voice(type, mtof(midi), 0, t, dur + 0.1);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = cutoff;
    const g = this.env(t, 0.008, dur * 0.4, dur * 0.6, peak);
    o.connect(lp).connect(g).connect(this.out);
  }

  private pluck(midi: number, t: number, dur: number, type: OscillatorType, peak: number, cutoff: number): void {
    const o = this.voice(type, mtof(midi), 0, t, dur + 0.05);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(cutoff, t);
    lp.frequency.exponentialRampToValueAtTime(300, t + dur);
    const g = this.env(t, 0.004, 0.01, dur, peak);
    o.connect(lp).connect(g).connect(this.out);
  }

  private kick(t: number, vel: number): void {
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = this.env(t, 0.002, 0.02, 0.22, 0.7 * vel);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + 0.3);
  }

  private noiseHit(t: number, dur: number, peak: number, hp: number, lp: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const hpf = this.ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = hp;
    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = lp;
    const g = this.env(t, 0.001, 0.004, dur, peak);
    src.connect(hpf).connect(lpf).connect(g).connect(this.out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  private snare(t: number, vel: number): void {
    this.noiseHit(t, 0.16, 0.3 * vel, 1200, 6500);
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(120, t + 0.08);
    const g = this.env(t, 0.001, 0.01, 0.1, 0.18 * vel);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + 0.15);
  }

  private clap(t: number): void {
    this.noiseHit(t, 0.12, 0.28, 900, 5200);
    this.noiseHit(t + 0.012, 0.1, 0.2, 900, 5200);
  }

  private hat(t: number, peak: number, dur: number): void {
    this.noiseHit(t, dur, peak * 0.5, 6500, 14000);
  }

  dispose(): void {
    this.stop();
  }
}
