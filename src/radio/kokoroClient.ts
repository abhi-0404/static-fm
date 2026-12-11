/**
 * Main-thread side of the Kokoro worker: loads the model in the worker, runs synthesis jobs one at a time and
 * races each one against a timeout and an optional AbortSignal. Knows nothing about Web Audio; it returns raw PCM.
 * The Worker is created through an injected factory so tests can use a fake and so a failure to create it
 * simply means "Kokoro unavailable" (the caller then stays on the browser voice).
 */
import { KOKORO_MODEL_ID, type KokoroInMessage, type KokoroOutMessage } from './kokoroProtocol';
import { readingTimeMs } from './voiceShared';

export interface SynthResult {
  audio: Float32Array;
  sampleRate: number;
}

/** The slice of the Worker API the client uses (the real Worker satisfies it). */
export interface WorkerLike {
  postMessage(message: KokoroInMessage): void;
  terminate(): void;
  onmessage: ((ev: MessageEvent<KokoroOutMessage>) => void) | null;
  onerror: ((ev: ErrorEvent) => void) | null;
}
export type WorkerFactory = () => WorkerLike;

export class SynthTimeoutError extends Error {
  constructor(ms: number) {
    super(`kokoro synthesis timed out after ${ms} ms`);
    this.name = 'SynthTimeoutError';
  }
}

export class SynthAbortError extends Error {
  constructor() {
    super('kokoro synthesis cancelled');
    this.name = 'AbortError';
  }
}

/** How long one line may take to synthesise: max(4 s, twice its reading time plus 3 s). */
export function synthTimeoutMs(text: string): number {
  return Math.max(4000, readingTimeMs(text) * 2 + 3000);
}

interface Job {
  id: number;
  text: string;
  voice: string;
  speed: number;
  timeoutMs: number;
  signal?: AbortSignal;
  resolve(r: SynthResult): void;
  reject(e: Error): void;
  cleanup(): void;
}

export class KokoroClient {
  private worker: WorkerLike | undefined;
  private loading: Promise<boolean> | undefined;
  private isReady = false;
  private readonly queue: Job[] = [];
  private running: { job: Job; timer: ReturnType<typeof setTimeout> } | null = null;
  private nextId = 1;
  private settleInit: ((ok: boolean) => void) | null = null;

  constructor(private readonly factory: WorkerFactory) {}

  ready(): boolean {
    return this.isReady;
  }

  /** Start the worker and the model download once. Resolves false (never rejects) if it cannot run here. */
  load(): Promise<boolean> {
    this.loading ??= this.start();
    return this.loading;
  }

  /**
   * Synthesise one line. Jobs run one at a time in order; the timeout starts when the job is handed to the
   * worker, not while it waits in line. Rejects with SynthTimeoutError, SynthAbortError or the worker's error.
   */
  synth(text: string, voice: string, speed: number, opts: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<SynthResult> {
    return new Promise<SynthResult>((resolve, reject) => {
      if (!this.isReady || !this.worker) return reject(new Error('kokoro is not loaded'));
      if (opts.signal?.aborted) return reject(new SynthAbortError());
      const onAbort = (): void => this.abortJob(job);
      const job: Job = {
        id: this.nextId++,
        text,
        voice,
        speed,
        timeoutMs: opts.timeoutMs ?? synthTimeoutMs(text),
        signal: opts.signal,
        resolve,
        reject,
        cleanup: () => opts.signal?.removeEventListener('abort', onAbort),
      };
      opts.signal?.addEventListener('abort', onAbort, { once: true });
      this.queue.push(job);
      this.pump();
    });
  }

  /** Terminate the worker (tests, scene teardown). Pending jobs are rejected. */
  dispose(): void {
    this.isReady = false;
    this.worker?.terminate();
    this.worker = undefined;
    this.settleInit?.(false);
    const err = new Error('kokoro worker disposed');
    if (this.running) this.finishRunning(err);
    for (const job of this.queue.splice(0)) this.failJob(job, err);
  }

  private start(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      try {
        if (typeof WebAssembly === 'undefined') return resolve(false);
        const worker = this.factory();
        this.worker = worker;
        this.settleInit = (ok) => {
          this.settleInit = null;
          this.isReady = ok;
          if (!ok) {
            worker.terminate();
            if (this.worker === worker) this.worker = undefined;
          }
          resolve(ok);
        };
        worker.onmessage = (ev) => this.onMessage(ev.data);
        worker.onerror = (ev) => {
          console.warn('[voice] kokoro worker error', ev.message);
          if (this.settleInit) this.settleInit(false);
          else this.dispose();
        };
        worker.postMessage({ type: 'init', modelId: KOKORO_MODEL_ID, dtype: 'q8', device: 'wasm' });
      } catch (err) {
        console.warn('[voice] kokoro worker could not be created, staying on browser voice', err);
        resolve(false);
      }
    });
  }

  private onMessage(msg: KokoroOutMessage): void {
    switch (msg.type) {
      case 'ready':
        this.settleInit?.(true);
        return;
      case 'init_error':
        console.warn('[voice] kokoro unavailable, staying on browser voice', msg.error);
        this.settleInit?.(false);
        return;
      case 'result':
      case 'error': {
        // A reply for a job that already timed out or was aborted is ignored.
        const run = this.running;
        if (!run || run.job.id !== msg.id) return;
        if (msg.type === 'result') this.finishRunning(null, { audio: msg.audio, sampleRate: msg.sampleRate });
        else this.finishRunning(new Error(msg.error));
        return;
      }
    }
  }

  private pump(): void {
    if (this.running || !this.worker) return;
    const job = this.queue.shift();
    if (!job) return;
    const timer = setTimeout(() => {
      if (this.running?.job === job) this.finishRunning(new SynthTimeoutError(job.timeoutMs));
    }, job.timeoutMs);
    this.running = { job, timer };
    this.worker.postMessage({ type: 'synth', id: job.id, text: job.text, voice: job.voice, speed: job.speed });
  }

  private finishRunning(err: Error | null, result?: SynthResult): void {
    const run = this.running;
    if (!run) return;
    clearTimeout(run.timer);
    this.running = null;
    run.job.cleanup();
    if (err) run.job.reject(err);
    else run.job.resolve(result!);
    this.pump();
  }

  private abortJob(job: Job): void {
    if (this.running?.job === job) {
      this.finishRunning(new SynthAbortError());
      return;
    }
    const i = this.queue.indexOf(job);
    if (i >= 0) {
      this.queue.splice(i, 1);
      this.failJob(job, new SynthAbortError());
    }
  }

  private failJob(job: Job, err: Error): void {
    job.cleanup();
    job.reject(err);
  }
}
