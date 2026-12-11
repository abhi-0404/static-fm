/**
 * Voice engine on Kokoro-82M (kokoro-js). The model lives in a dedicated Web Worker (kokoro.worker.ts) so
 * synthesis never blocks a frame; this class only turns the returned PCM into Web Audio playback through a
 * "cheap radio" chain: band-limit, squash, make up gain.
 *
 * There is exactly one KokoroVoice (and therefore one worker and one model) per page: use sharedKokoroVoice().
 * Three failures in a row (timeouts included) switch Kokoro off for the rest of the session.
 */
import { hashString } from '../core/rng';
import type { RadioLine } from '../ai/types';
import { KokoroClient, SynthAbortError, synthTimeoutMs, type SynthResult, type WorkerLike } from './kokoroClient';
import { onAbort, readingTimeMs, type VoiceEngine } from './voiceShared';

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

const CACHE_LIMIT = 10;
/** After this many failed lines in a row Kokoro stays off for the session and the browser voice takes over. */
export const MAX_CONSECUTIVE_FAILURES = 3;

const isAbort = (err: unknown): boolean => err instanceof SynthAbortError || (err instanceof Error && err.name === 'AbortError');

export class KokoroVoice implements VoiceEngine {
  readonly name = 'kokoro';
  private ctx: AudioContext | undefined;
  private input: AudioNode | undefined;
  private source: AudioBufferSourceNode | null = null;
  private finishCurrent: (() => void) | null = null;
  private readonly cache = new Map<string, Promise<AudioBuffer>>();
  private failures = 0;

  constructor(ctx?: AudioContext, private readonly client: KokoroClient = sharedClient()) {
    this.ctx = ctx;
  }

  /** True when the model is loaded and has not failed three lines in a row. */
  ready(): boolean {
    return this.client.ready() && this.failures < MAX_CONSECUTIVE_FAILURES;
  }

  /** Start the worker and the model download once. Resolves false (never rejects) if it cannot run here. */
  load(): Promise<boolean> {
    return this.client.load();
  }

  /** Use this audio context unless one is already running (the shared voice outlives settings changes). */
  adoptContext(ctx: AudioContext | undefined): void {
    if (!ctx || (this.ctx && this.ctx.state !== 'closed')) return;
    this.ctx = ctx;
    this.input = undefined;
  }

  prefetch(lines: RadioLine[], signal?: AbortSignal): void {
    if (!this.ready()) return;
    for (const l of lines) this.buffer(l, signal).catch(() => undefined);
  }

  /**
   * Synthesise and play one line. Rejects when synthesis fails or times out (the caller falls back to the browser
   * voice for this line); resolves quietly when `signal` aborts, before or after synthesis.
   */
  async speak(line: RadioLine, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return;
    let buffer: AudioBuffer;
    try {
      buffer = await this.bufferWithRetry(line, signal);
    } catch (err) {
      if (signal?.aborted) return;
      this.failures++;
      throw err;
    }
    this.failures = 0;
    if (signal?.aborted) return;
    await this.play(buffer, line.text, signal);
  }

  stop(): void {
    try {
      this.source?.stop();
    } catch {
      // already stopped
    }
    this.finishCurrent?.();
  }

  /** A prefetch started for a skipped segment can be cancelled under a live caller: ask again once. */
  private async bufferWithRetry(line: RadioLine, signal?: AbortSignal): Promise<AudioBuffer> {
    try {
      return await this.buffer(line, signal);
    } catch (err) {
      if (isAbort(err) && !signal?.aborted) return this.buffer(line, signal);
      throw err;
    }
  }

  private buffer(line: RadioLine, signal?: AbortSignal): Promise<AudioBuffer> {
    const { voice, speed } = kokoroVoiceFor(line);
    const key = `${voice}|${line.text}`;
    let job = this.cache.get(key);
    if (!job) {
      const created: Promise<AudioBuffer> = this.client
        .synth(line.text, voice, speed, { signal, timeoutMs: synthTimeoutMs(line.text) })
        .then((r) => this.toBuffer(r));
      job = created;
      this.cache.set(key, created);
      // A failed or cancelled job must not stay cached, or the next attempt would get the same rejection.
      created.catch(() => {
        if (this.cache.get(key) === created) this.cache.delete(key);
      });
      if (this.cache.size > CACHE_LIMIT) this.cache.delete(this.cache.keys().next().value as string);
    }
    return signal ? this.raceAbort(job, signal) : job;
  }

  /** Let one caller stop waiting for a shared job without cancelling the job for everyone. */
  private raceAbort<T>(job: Promise<T>, signal: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const off = onAbort(signal, () => reject(new SynthAbortError()));
      job.then(
        (v) => {
          off();
          resolve(v);
        },
        (e: unknown) => {
          off();
          reject(e);
        },
      );
    });
  }

  private toBuffer(r: SynthResult): AudioBuffer {
    const buffer = this.context().createBuffer(1, r.audio.length, r.sampleRate);
    buffer.copyToChannel(r.audio as Float32Array<ArrayBuffer>, 0);
    return buffer;
  }

  private context(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioContext();
      this.input = undefined;
    }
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

  private play(buffer: AudioBuffer, text: string, signal?: AbortSignal): Promise<void> {
    const ctx = this.context();
    void ctx.resume();
    this.stop();
    return new Promise<void>((resolve) => {
      if (signal?.aborted) return resolve();
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.input!);
      let done = false;
      const finish = (): void => {
        if (done) return;
        done = true;
        clearTimeout(safety);
        offAbort();
        if (this.source === src) this.source = null;
        if (this.finishCurrent === finish) this.finishCurrent = null;
        resolve();
      };
      const safety = setTimeout(finish, Math.max(readingTimeMs(text), buffer.duration * 1000) + 1500);
      src.onended = finish;
      this.source = src;
      this.finishCurrent = finish;
      const offAbort = onAbort(signal, () => {
        try {
          src.stop();
        } catch {
          // not started yet or already stopped
        }
        finish();
      });
      src.start();
    });
  }
}

// ---------- the one shared worker and voice ----------

/** Creates the module worker. Vite bundles the file referenced by this exact `new Worker(new URL(...))` form. */
function createKokoroWorker(): WorkerLike {
  if (typeof Worker === 'undefined') throw new Error('Web Workers are not available');
  return new Worker(new URL('./kokoro.worker.ts', import.meta.url), { type: 'module' });
}

let client: KokoroClient | undefined;
let shared: KokoroVoice | undefined;

function sharedClient(): KokoroClient {
  client ??= new KokoroClient(createKokoroWorker);
  return client;
}

/**
 * The single page-wide KokoroVoice. Every voice-mode switch reuses it, so the model is loaded at most once
 * (changing the voice setting can never load a second copy).
 */
export function sharedKokoroVoice(ctx?: AudioContext): KokoroVoice {
  shared ??= new KokoroVoice(ctx, sharedClient());
  shared.adoptContext(ctx);
  return shared;
}
