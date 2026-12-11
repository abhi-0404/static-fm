import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RadioLine } from '../../src/ai/types';
import { KokoroClient, SynthAbortError, SynthTimeoutError, synthTimeoutMs, type WorkerLike } from '../../src/radio/kokoroClient';
import type { KokoroInMessage, KokoroOutMessage } from '../../src/radio/kokoroProtocol';
import { createVoiceEngine, readingTimeMs } from '../../src/radio/voice';
import { KokoroVoice, MAX_CONSECUTIVE_FAILURES, sharedKokoroVoice } from '../../src/radio/voiceKokoro';

const line = (text = 'Good evening, Port Halcyon.'): RadioLine => ({ speaker: 'Dusty Velour', voice: 'host', text });

/** A scripted stand-in for the module worker. */
class FakeWorker implements WorkerLike {
  static instances: FakeWorker[] = [];
  onmessage: WorkerLike['onmessage'] = null;
  onerror: WorkerLike['onerror'] = null;
  posted: KokoroInMessage[] = [];
  terminated = false;
  /** When set, the worker answers by itself: 'ready' to init, 'result' to every synth. */
  auto: { init?: 'ready' | 'error'; synth?: 'result' | 'error' | 'silent' } = { init: 'ready', synth: 'result' };
  constructor() {
    FakeWorker.instances.push(this);
  }
  postMessage(m: KokoroInMessage): void {
    this.posted.push(m);
    queueMicrotask(() => {
      if (m.type === 'init') {
        if (this.auto.init === 'ready') this.reply({ type: 'ready' });
        else if (this.auto.init === 'error') this.reply({ type: 'init_error', error: 'no wasm' });
      } else if (this.auto.synth === 'result') this.reply({ type: 'result', id: m.id, audio: new Float32Array(2400), sampleRate: 24000 });
      else if (this.auto.synth === 'error') this.reply({ type: 'error', id: m.id, error: 'boom' });
    });
  }
  terminate(): void {
    this.terminated = true;
  }
  reply(m: KokoroOutMessage): void {
    this.onmessage?.({ data: m } as MessageEvent<KokoroOutMessage>);
  }
  synths(): Extract<KokoroInMessage, { type: 'synth' }>[] {
    return this.posted.filter((m): m is Extract<KokoroInMessage, { type: 'synth' }> => m.type === 'synth');
  }
}

async function loadedClient(auto?: FakeWorker['auto']): Promise<{ client: KokoroClient; worker: FakeWorker }> {
  let worker!: FakeWorker;
  const client = new KokoroClient(() => {
    worker = new FakeWorker();
    if (auto) worker.auto = auto;
    return worker;
  });
  expect(await client.load()).toBe(true);
  return { client, worker };
}

/** Just enough Web Audio for KokoroVoice. */
class FakeNode {
  frequency = { value: 0 };
  gain = { value: 0 };
  threshold = { value: 0 };
  ratio = { value: 0 };
  type = '';
  connect<T>(n: T): T {
    return n;
  }
}
class FakeSource extends FakeNode {
  buffer: unknown;
  onended: (() => void) | null = null;
  started = false;
  stopped = false;
  start(): void {
    this.started = true;
  }
  stop(): void {
    this.stopped = true;
    this.onended?.();
  }
}
class FakeCtx {
  state = 'running';
  destination = {};
  sources: FakeSource[] = [];
  createBuffer(_c: number, len: number, rate: number) {
    return { duration: len / rate, copyToChannel: () => undefined };
  }
  createBiquadFilter = () => new FakeNode();
  createDynamicsCompressor = () => new FakeNode();
  createGain = () => new FakeNode();
  createBufferSource(): FakeSource {
    const s = new FakeSource();
    this.sources.push(s);
    return s;
  }
  resume = () => Promise.resolve();
}
const asCtx = (c: FakeCtx): AudioContext => c as unknown as AudioContext;

beforeEach(() => {
  FakeWorker.instances = [];
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('synth timeout', () => {
  it('is max(4000, readingTime * 2 + 3000)', () => {
    expect(synthTimeoutMs('Hi there')).toBe(Math.max(4000, readingTimeMs('Hi there') * 2 + 3000));
    expect(synthTimeoutMs('Hi there')).toBe(6200);
    const long = 'x'.repeat(240);
    expect(synthTimeoutMs(long)).toBe(readingTimeMs(long) * 2 + 3000);
    expect(synthTimeoutMs(long)).toBeGreaterThan(30_000);
  });
});

describe('KokoroClient (worker protocol)', () => {
  it('sends init with model, q8 and wasm, then resolves ready', async () => {
    const { client, worker } = await loadedClient();
    expect(client.ready()).toBe(true);
    expect(worker.posted[0]).toEqual({ type: 'init', modelId: 'onnx-community/Kokoro-82M-v1.0-ONNX', dtype: 'q8', device: 'wasm' });
  });

  it('synth sends {id, text, voice, speed} and resolves with audio and sampleRate', async () => {
    const { client, worker } = await loadedClient();
    const r = await client.synth('Hello', 'am_michael', 0.95);
    expect(worker.synths()[0]).toMatchObject({ type: 'synth', text: 'Hello', voice: 'am_michael', speed: 0.95 });
    expect(r.sampleRate).toBe(24000);
    expect(r.audio).toBeInstanceOf(Float32Array);
  });

  it('runs jobs one at a time, in order', async () => {
    const { client, worker } = await loadedClient({ init: 'ready', synth: 'silent' });
    const a = client.synth('a', 'v', 1);
    const b = client.synth('b', 'v', 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.synths().map((m) => m.text)).toEqual(['a']);
    worker.reply({ type: 'result', id: worker.synths()[0]!.id, audio: new Float32Array(1), sampleRate: 1 });
    await a;
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.synths().map((m) => m.text)).toEqual(['a', 'b']);
    worker.reply({ type: 'result', id: worker.synths()[1]!.id, audio: new Float32Array(1), sampleRate: 1 });
    await b;
  });

  it('rejects with the worker error', async () => {
    const { client } = await loadedClient({ init: 'ready', synth: 'error' });
    await expect(client.synth('x', 'v', 1)).rejects.toThrow('boom');
  });

  it('times out, then keeps serving later jobs and ignores the late reply', async () => {
    const { client, worker } = await loadedClient({ init: 'ready', synth: 'silent' });
    const first = client.synth('slow line', 'v', 1, { timeoutMs: 4000 });
    const caught = first.catch((e: unknown) => e);
    const second = client.synth('next line', 'v', 1, { timeoutMs: 4000 });
    await vi.advanceTimersByTimeAsync(3999);
    expect(await Promise.race([caught, 'pending'])).toBe('pending');
    await vi.advanceTimersByTimeAsync(2);
    expect(await caught).toBeInstanceOf(SynthTimeoutError);
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.synths().map((m) => m.text)).toEqual(['slow line', 'next line']);
    // the zombie job answers late: must not resolve the second job
    worker.reply({ type: 'result', id: worker.synths()[0]!.id, audio: new Float32Array(1), sampleRate: 1 });
    worker.reply({ type: 'result', id: worker.synths()[1]!.id, audio: new Float32Array(3), sampleRate: 9 });
    expect((await second).sampleRate).toBe(9);
  });

  it('the timeout clock starts when the job reaches the worker, not while it waits in line', async () => {
    const { client, worker } = await loadedClient({ init: 'ready', synth: 'silent' });
    const a = client.synth('a', 'v', 1, { timeoutMs: 4000 });
    const b = client.synth('b', 'v', 1, { timeoutMs: 4000 });
    await vi.advanceTimersByTimeAsync(3000);
    worker.reply({ type: 'result', id: worker.synths()[0]!.id, audio: new Float32Array(1), sampleRate: 1 });
    await a;
    await vi.advanceTimersByTimeAsync(3000); // 6 s since b was requested, only 3 s since it was sent
    worker.reply({ type: 'result', id: worker.synths()[1]!.id, audio: new Float32Array(1), sampleRate: 1 });
    await expect(b).resolves.toBeDefined();
  });

  it('abort cancels a queued job without sending it and a running job immediately', async () => {
    const { client, worker } = await loadedClient({ init: 'ready', synth: 'silent' });
    const c1 = new AbortController();
    const c2 = new AbortController();
    const running = client.synth('running', 'v', 1, { signal: c1.signal }).catch((e: unknown) => e);
    const queued = client.synth('queued', 'v', 1, { signal: c2.signal }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(0);
    c2.abort();
    expect(await queued).toBeInstanceOf(SynthAbortError);
    c1.abort();
    expect(await running).toBeInstanceOf(SynthAbortError);
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.synths().map((m) => m.text)).toEqual(['running']);
    await expect(client.synth('x', 'v', 1, { signal: c1.signal })).rejects.toBeInstanceOf(SynthAbortError);
  });

  it('resolves load() false (never rejects) on init_error, a throwing factory, or a worker error', async () => {
    const bad = new KokoroClient(() => {
      const w = new FakeWorker();
      w.auto = { init: 'error' };
      return w;
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await bad.load()).toBe(false);
    expect(bad.ready()).toBe(false);
    await expect(bad.synth('x', 'v', 1)).rejects.toThrow();
    const thrower = new KokoroClient(() => {
      throw new Error('no Worker here');
    });
    expect(await thrower.load()).toBe(false);
    let w!: FakeWorker;
    const crashing = new KokoroClient(() => (w = Object.assign(new FakeWorker(), { auto: {} })));
    const p = crashing.load();
    w.onerror?.({ message: 'syntax error' } as ErrorEvent);
    expect(await p).toBe(false);
  });
});

describe('KokoroVoice', () => {
  it('synthesises in the worker and plays through the shared context, then resolves when the source ends', async () => {
    const { client } = await loadedClient();
    const ctx = new FakeCtx();
    const voice = new KokoroVoice(asCtx(ctx), client);
    const done = vi.fn();
    void voice.speak(line()).then(done);
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.sources).toHaveLength(1);
    expect(ctx.sources[0]!.started).toBe(true);
    expect(done).not.toHaveBeenCalled();
    ctx.sources[0]!.onended?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toHaveBeenCalled();
  });

  it('does not play a line whose signal aborted while it was being synthesised', async () => {
    const ctx = new FakeCtx();
    let release!: () => void;
    const client = {
      ready: () => true,
      load: async () => true,
      // ignores the signal on purpose: the voice itself must check the token after synthesis
      synth: () => new Promise((resolve) => (release = () => resolve({ audio: new Float32Array(10), sampleRate: 24000 }))),
    } as unknown as KokoroClient;
    const voice = new KokoroVoice(asCtx(ctx), client);
    const ac = new AbortController();
    const done = vi.fn();
    void voice.speak(line(), ac.signal).then(done);
    await vi.advanceTimersByTimeAsync(0);
    ac.abort();
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toHaveBeenCalled();
    expect(ctx.sources).toHaveLength(0);
  });

  it('stops a playing source when the signal aborts or stop() is called, and counts neither as a failure', async () => {
    const { client } = await loadedClient();
    const ctx = new FakeCtx();
    const voice = new KokoroVoice(asCtx(ctx), client);
    const ac = new AbortController();
    const done = vi.fn();
    void voice.speak(line('First line here.'), ac.signal).then(done);
    await vi.advanceTimersByTimeAsync(0);
    ac.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.sources[0]!.stopped).toBe(true);
    expect(done).toHaveBeenCalled();
    void voice.speak(line('Second line here.')).then(done);
    await vi.advanceTimersByTimeAsync(0);
    voice.stop();
    expect(ctx.sources[1]!.stopped).toBe(true);
    expect(voice.ready()).toBe(true);
  });

  it('rejects when synthesis fails; after 3 failures in a row it reports not ready for the session', async () => {
    const { client } = await loadedClient({ init: 'ready', synth: 'error' });
    const voice = new KokoroVoice(asCtx(new FakeCtx()), client);
    for (let i = 0; i < MAX_CONSECUTIVE_FAILURES; i++) {
      expect(voice.ready()).toBe(true);
      await expect(voice.speak(line(`line number ${i}`))).rejects.toThrow('boom');
    }
    expect(voice.ready()).toBe(false);
  });

  it('a success resets the failure streak', async () => {
    const { client, worker } = await loadedClient({ init: 'ready', synth: 'error' });
    const ctx = new FakeCtx();
    const voice = new KokoroVoice(asCtx(ctx), client);
    await expect(voice.speak(line('fail one'))).rejects.toThrow();
    await expect(voice.speak(line('fail two'))).rejects.toThrow();
    worker.auto.synth = 'result';
    void voice.speak(line('works'));
    await vi.advanceTimersByTimeAsync(0);
    ctx.sources[0]!.onended?.();
    worker.auto.synth = 'error';
    await expect(voice.speak(line('fail three'))).rejects.toThrow();
    await expect(voice.speak(line('fail four'))).rejects.toThrow();
    expect(voice.ready()).toBe(true);
  });

  it('a timed out line rejects (so the caller can use the browser voice) and counts as a failure', async () => {
    const { client } = await loadedClient({ init: 'ready', synth: 'silent' });
    const voice = new KokoroVoice(asCtx(new FakeCtx()), client);
    const result = voice.speak(line('Short.')).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(synthTimeoutMs('Short.') + 10);
    expect(await result).toBeInstanceOf(SynthTimeoutError);
  });
});

describe('voice engine selection (singleton worker, browser fallback)', () => {
  function stubBrowserSpeech() {
    const spoken: string[] = [];
    vi.stubGlobal('SpeechSynthesisUtterance', class { text: string; pitch = 1; rate = 1; voice = null; onend: (() => void) | null = null; onerror: (() => void) | null = null; constructor(t: string) { this.text = t; } });
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [],
      cancel: () => undefined,
      speak: (u: { text: string; onend: (() => void) | null }) => {
        spoken.push(u.text);
        setTimeout(() => u.onend?.(), 10);
      },
    });
    return spoken;
  }

  it('changing the voice setting never creates a second worker or model', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const ctx = asCtx(new FakeCtx());
    createVoiceEngine('kokoro', ctx);
    createVoiceEngine('auto', ctx).speak(line()).catch(() => undefined);
    createVoiceEngine('kokoro', ctx);
    createVoiceEngine('browser', ctx);
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeWorker.instances).toHaveLength(1);
    expect(sharedKokoroVoice()).toBe(sharedKokoroVoice(ctx));
    expect(FakeWorker.instances[0]!.posted.filter((m) => m.type === 'init')).toHaveLength(1);
  });

  it('falls back to the browser voice for a line when Kokoro synthesis fails', async () => {
    const spoken = stubBrowserSpeech();
    vi.stubGlobal('Worker', FakeWorker);
    vi.spyOn(FakeWorker.prototype, 'postMessage').mockImplementation(function (this: FakeWorker, m: KokoroInMessage) {
      this.posted.push(m);
      queueMicrotask(() => {
        if (m.type === 'init') this.reply({ type: 'ready' });
        else this.reply({ type: 'error', id: m.id, error: 'boom' });
      });
    });
    const engine = createVoiceEngine('kokoro', asCtx(new FakeCtx()));
    await vi.advanceTimersByTimeAsync(0); // model "loads"
    const done = vi.fn();
    void engine.speak(line('Fallback please.')).then(done);
    await vi.advanceTimersByTimeAsync(100);
    expect(spoken).toEqual(['Fallback please.']);
    expect(done).toHaveBeenCalled();
    expect(engine.name).toBe('browser');
  });
});
