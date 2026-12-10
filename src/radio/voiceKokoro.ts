/**
 * Voice engine on Kokoro-82M (kokoro-js), loaded lazily the first time it is needed.
 * Audio goes through Web Audio with a "cheap radio" chain: band-limit, squash, make up gain.
 */
import { hashString } from '../core/rng';
import type { RadioLine } from '../ai/types';
import { readingTimeMs, type VoiceEngine } from './voiceShared';

const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';

/** One place to change who sounds like what. Callers rotate by name so the same caller keeps the same voice. */
export const KOKORO_VOICES: Record<RadioLine['voice'], { voices: string[]; speed: number }> = {
  host: { voices: ['am_michael'], speed: 0.95 },
  caller: { voices: ['af_bella', 'am_puck', 'bf_emma'], speed: 1.05 },
  news: { voices: ['af_heart'], speed: 1.0 },
  ad: { voices: ['bm_lewis'], speed: 1.12 },
};

/** The Kokoro voice id for a line. */
export function kokoroVoiceFor(line: RadioLine): { voice: string; speed: number } {
  const entry = KOKORO_VOICES[line.voice];
  return { voice: entry.voices[hashString(line.speaker) % entry.voices.length]!, speed: entry.speed };
}

interface Tts {
  generate(text: string, opts: { voice: never; speed: number }): Promise<{ audio: Float32Array; sampling_rate: number }>;
}

const CACHE_LIMIT = 10;

export class KokoroVoice implements VoiceEngine {
  readonly name = 'kokoro';
  private tts: Tts | undefined;
  private loading: Promise<boolean> | undefined;
  private ctx: AudioContext | undefined;
  private input: AudioNode | undefined;
  private source: AudioBufferSourceNode | null = null;
  private finishCurrent: (() => void) | null = null;
  private readonly cache = new Map<string, Promise<AudioBuffer | null>>();
  private synthChain: Promise<unknown> = Promise.resolve();

  constructor(ctx?: AudioContext) {
    this.ctx = ctx;
  }

  ready(): boolean {
    return this.tts !== undefined;
  }

  /** Download and initialise the model once. Resolves false (never rejects) if it cannot run here. */
  load(): Promise<boolean> {
    this.loading ??= this.doLoad();
    return this.loading;
  }

  prefetch(lines: RadioLine[]): void {
    if (!this.ready()) return;
    for (const l of lines) void this.synth(l);
  }

  async speak(line: RadioLine): Promise<void> {
    const buffer = await this.synth(line);
    if (!buffer) throw new Error('kokoro could not synthesise this line');
    await this.play(buffer, line.text);
  }

  stop(): void {
    try {
      this.source?.stop();
    } catch {
      // already stopped
    }
    this.finishCurrent?.();
  }

  private async doLoad(): Promise<boolean> {
    try {
      if (typeof WebAssembly === 'undefined') return false;
      const { KokoroTTS } = await import('kokoro-js');
      this.tts = (await KokoroTTS.from_pretrained(MODEL_ID, { dtype: 'q8', device: 'wasm' })) as unknown as Tts;
      return true;
    } catch (err) {
      console.warn('[voice] kokoro unavailable, staying on browser voice', err);
      return false;
    }
  }

  private synth(line: RadioLine): Promise<AudioBuffer | null> {
    const { voice, speed } = kokoroVoiceFor(line);
    const key = `${voice}|${line.text}`;
    const cached = this.cache.get(key);
    if (cached) return cached;
    const job = this.synthChain.then(() => this.generate(line.text, voice, speed));
    this.synthChain = job.catch(() => null);
    this.cache.set(key, job);
    if (this.cache.size > CACHE_LIMIT) this.cache.delete(this.cache.keys().next().value as string);
    return job;
  }

  private async generate(text: string, voice: string, speed: number): Promise<AudioBuffer | null> {
    if (!this.tts) return null;
    try {
      const raw = await this.tts.generate(text, { voice: voice as never, speed });
      const ctx = this.context();
      const buffer = ctx.createBuffer(1, raw.audio.length, raw.sampling_rate);
      buffer.copyToChannel(new Float32Array(raw.audio), 0);
      return buffer;
    } catch (err) {
      console.warn('[voice] kokoro synthesis failed', err);
      return null;
    }
  }

  private context(): AudioContext {
    if (!this.ctx) this.ctx = new AudioContext();
    if (!this.input) this.input = this.buildChain(this.ctx);
    return this.ctx;
  }

  /** highpass + lowpass + compressor + gain: the "small kitchen radio" sound. */
  private buildChain(ctx: AudioContext): AudioNode {
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 320;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3600;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -26;
    comp.ratio.value = 6;
    const gain = ctx.createGain();
    gain.gain.value = 1.5;
    hp.connect(lp).connect(comp).connect(gain).connect(ctx.destination);
    return hp;
  }

  private play(buffer: AudioBuffer, text: string): Promise<void> {
    const ctx = this.context();
    void ctx.resume();
    this.stop();
    return new Promise<void>((resolve) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.input!);
      let done = false;
      const finish = (): void => {
        if (done) return;
        done = true;
        clearTimeout(safety);
        if (this.source === src) this.source = null;
        if (this.finishCurrent === finish) this.finishCurrent = null;
        resolve();
      };
      const safety = setTimeout(finish, Math.max(readingTimeMs(text), buffer.duration * 1000) + 1500);
      src.onended = finish;
      this.source = src;
      this.finishCurrent = finish;
      src.start();
    });
  }
}
