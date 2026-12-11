/**
 * Dedicated module worker that owns the Kokoro-82M model, so synthesis (hundreds of ms to seconds of wasm work)
 * never blocks the render loop. Created by kokoroClient via
 * `new Worker(new URL('./kokoro.worker.ts', import.meta.url), { type: 'module' })`, which Vite bundles.
 *
 * Protocol (see kokoroProtocol.ts):
 *   in:  { type: 'init', modelId, dtype: 'q8', device: 'wasm' }  ->  { type: 'ready' } | { type: 'init_error', error }
 *   in:  { type: 'synth', id, text, voice, speed }               ->  { type: 'result', id, audio, sampleRate } | { type: 'error', id, error }
 */
import { KokoroTTS } from 'kokoro-js';
import type { KokoroInMessage, KokoroOutMessage } from './kokoroProtocol';

interface Tts {
  generate(text: string, opts: { voice: never; speed: number }): Promise<{ audio: Float32Array; sampling_rate: number }>;
}

interface WorkerScope {
  onmessage: ((ev: MessageEvent<KokoroInMessage>) => void) | null;
  postMessage(message: KokoroOutMessage, transfer?: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;
let tts: Tts | undefined;
/** Requests run one at a time, in arrival order, even if the client posts several. */
let chain: Promise<unknown> = Promise.resolve();

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

async function init(msg: Extract<KokoroInMessage, { type: 'init' }>): Promise<void> {
  try {
    tts = (await KokoroTTS.from_pretrained(msg.modelId, { dtype: msg.dtype, device: msg.device })) as unknown as Tts;
    scope.postMessage({ type: 'ready' });
  } catch (err) {
    scope.postMessage({ type: 'init_error', error: messageOf(err) });
  }
}

async function synth(msg: Extract<KokoroInMessage, { type: 'synth' }>): Promise<void> {
  try {
    if (!tts) throw new Error('model not loaded');
    const raw = await tts.generate(msg.text, { voice: msg.voice as never, speed: msg.speed });
    const audio = new Float32Array(raw.audio);
    scope.postMessage({ type: 'result', id: msg.id, audio, sampleRate: raw.sampling_rate }, [audio.buffer]);
  } catch (err) {
    scope.postMessage({ type: 'error', id: msg.id, error: messageOf(err) });
  }
}

scope.onmessage = (ev) => {
  const msg = ev.data;
  if (msg.type === 'init') chain = chain.then(() => init(msg));
  else if (msg.type === 'synth') chain = chain.then(() => synth(msg));
};
