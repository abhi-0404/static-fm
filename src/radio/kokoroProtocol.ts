/** Messages between the main thread (kokoroClient.ts) and kokoro.worker.ts. Types and constants only. */

export const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';

export type KokoroInMessage =
  | { type: 'init'; modelId: string; dtype: 'q8'; device: 'wasm' }
  | { type: 'synth'; id: number; text: string; voice: string; speed: number };

export type KokoroOutMessage =
  | { type: 'ready' }
  | { type: 'init_error'; error: string }
  /** `audio` is mono PCM, transferred (not copied) to the main thread. */
  | { type: 'result'; id: number; audio: Float32Array; sampleRate: number }
  | { type: 'error'; id: number; error: string };
