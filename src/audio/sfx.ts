/** Procedural sound effects: continuous (engine, skid, siren) and one-shot (crash, smash, cash, UI). */
export class Sfx {
  private readonly noise: AudioBuffer;
  private readonly engineGain: GainNode;
  private readonly engineLp: BiquadFilterNode;
  private readonly engineSaw: OscillatorNode;
  private readonly engineSq: OscillatorNode;
  private readonly skidGain: GainNode;
  private readonly skidBp: BiquadFilterNode;
  private readonly sirenGain: GainNode;
  private readonly sirenOsc: OscillatorNode;
  private readonly sirenLfo: OscillatorNode;
  private readonly nodes: AudioScheduledSourceNode[] = [];

  constructor(
    private readonly ctx: AudioContext,
    private readonly out: AudioNode,
  ) {
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let seed = 987654321;
    for (let i = 0; i < len; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      d[i] = (seed / 4294967296) * 2 - 1;
    }

    // engine
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineLp = ctx.createBiquadFilter();
    this.engineLp.type = 'lowpass';
    this.engineLp.frequency.value = 400;
    this.engineSaw = this.osc('sawtooth', 50);
    this.engineSq = this.osc('square', 25);
    const sqGain = ctx.createGain();
    sqGain.gain.value = 0.5;
    this.engineSaw.connect(this.engineLp);
    this.engineSq.connect(sqGain).connect(this.engineLp);
    this.engineLp.connect(this.engineGain).connect(out);

    // skid
    const skidSrc = ctx.createBufferSource();
    skidSrc.buffer = this.noise;
    skidSrc.loop = true;
    this.skidBp = ctx.createBiquadFilter();
    this.skidBp.type = 'bandpass';
    this.skidBp.frequency.value = 1700;
    this.skidBp.Q.value = 3;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    skidSrc.connect(this.skidBp).connect(this.skidGain).connect(out);
    skidSrc.start();
    this.nodes.push(skidSrc);

    // siren: sawtooth swept by a slow triangle LFO
    this.sirenOsc = this.osc('sawtooth', 800);
    this.sirenLfo = this.osc('triangle', 0.55);
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 220;
    this.sirenLfo.connect(lfoDepth).connect(this.sirenOsc.frequency);
    const sirenLp = ctx.createBiquadFilter();
    sirenLp.type = 'lowpass';
    sirenLp.frequency.value = 2200;
    this.sirenGain = ctx.createGain();
    this.sirenGain.gain.value = 0;
    this.sirenOsc.connect(sirenLp).connect(this.sirenGain).connect(out);
  }

  private osc(type: OscillatorType, freq: number): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.start();
    this.nodes.push(o);
    return o;
  }

  /**
   * Engine hum. `speed` in m/s, `throttle` 0..1, `active` false when the player is on foot.
   */
  setEngine(speed: number, throttle: number, active: boolean): void {
    const t = this.ctx.currentTime;
    const f = 46 + Math.min(speed, 48) * 3.2 + throttle * 14;
    this.engineSaw.frequency.setTargetAtTime(f, t, 0.06);
    this.engineSq.frequency.setTargetAtTime(f / 2, t, 0.06);
    this.engineLp.frequency.setTargetAtTime(260 + speed * 22 + throttle * 380, t, 0.08);
    this.engineGain.gain.setTargetAtTime(active ? 0.035 + throttle * 0.03 + Math.min(speed, 40) * 0.0006 : 0, t, 0.1);
  }

  /** Tyre squeal level 0..1. */
  setSkid(level: number): void {
    const t = this.ctx.currentTime;
    this.skidGain.gain.setTargetAtTime(level * 0.09, t, 0.04);
    this.skidBp.frequency.setTargetAtTime(1500 + level * 900, t, 0.05);
  }

  /** Siren loudness 0..1 (0 = off). */
  setSiren(level: number): void {
    this.sirenGain.gain.setTargetAtTime(level * 0.045, this.ctx.currentTime, 0.15);
  }

  /** Crash thud scaled by impact speed (m/s). */
  crash(speed: number): void {
    const t = this.ctx.currentTime;
    const power = Math.min(1, speed / 28);
    this.noiseBurst(t, 0.35 + power * 0.3, 0.35 + power * 0.5, 60, 1800 + power * 1500);
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(34, t + 0.3);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.5 + power * 0.4, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + 0.45);
  }

  /** Light clatter for smashing a street prop. */
  smash(): void {
    const t = this.ctx.currentTime;
    this.noiseBurst(t, 0.18, 0.28, 900, 7000);
    this.ping(t + 0.01, 1180 + Math.random() * 400, 0.12, 0.06);
    this.ping(t + 0.04, 780 + Math.random() * 300, 0.1, 0.05);
  }

  /** Cash register: tick plus two bell tones. */
  cash(): void {
    const t = this.ctx.currentTime;
    this.noiseBurst(t, 0.04, 0.2, 3000, 9000);
    this.ping(t + 0.04, 1568, 0.35, 0.12);
    this.ping(t + 0.13, 2093, 0.5, 0.12);
  }

  /** Rising or falling UI blip. */
  blip(kind: 'confirm' | 'back' | 'alert' = 'confirm'): void {
    const t = this.ctx.currentTime;
    const [a, b] = kind === 'back' ? [520, 330] : kind === 'alert' ? [440, 880] : [440, 660];
    const o = this.ctx.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(a, t);
    o.frequency.setValueAtTime(b, t + 0.06);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.06, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + 0.2);
  }

  /** Little success arpeggio. */
  fanfare(): void {
    const t = this.ctx.currentTime;
    [523, 659, 784, 1047].forEach((f, i) => this.ping(t + i * 0.09, f, 0.35, 0.1));
  }

  /** Sad descending stinger for failing or being busted. */
  sting(): void {
    const t = this.ctx.currentTime;
    [392, 330, 262].forEach((f, i) => this.ping(t + i * 0.16, f, 0.5, 0.1, 'sawtooth'));
  }

  private noiseBurst(t: number, dur: number, peak: number, hp: number, lp: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const hpf = this.ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = hp;
    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = lp;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(hpf).connect(lpf).connect(g).connect(this.out);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  private ping(t: number, freq: number, dur: number, peak: number, type: OscillatorType = 'sine'): void {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  dispose(): void {
    for (const n of this.nodes) {
      try {
        n.stop();
      } catch {
        /* already stopped */
      }
    }
  }
}
