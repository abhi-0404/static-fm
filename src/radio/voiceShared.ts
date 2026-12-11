import type { RadioLine } from '../ai/types';

/** Speaks radio lines. Implementations never throw from speak() and always settle it. */
export interface VoiceEngine {
  readonly name: string;
  /** True when the engine can speak right now (model loaded, API present). */
  ready(): boolean;
  /**
   * Speak one line. Resolves when it is finished, interrupted, cancelled or a safety timeout fired.
   * `signal` is the cancellation token: once it aborts, the line must not start (even if synthesis was still running)
   * and a line already playing is cut off.
   */
  speak(line: RadioLine, signal?: AbortSignal): Promise<void>;
  /** Cut off whatever is being spoken (playing audio and browser speech). */
  stop(): void;
  /** Optional: start synthesising upcoming lines in the background so playback has no gaps. */
  prefetch?(lines: RadioLine[], signal?: AbortSignal): void;
}

/** How long a line takes to read silently (subtitles only mode): about 15 characters per second, min 1.6 s. */
export function readingTimeMs(text: string): number {
  return Math.max(1600, Math.round((text.length / 15) * 1000));
}

/**
 * Run `fn` when the signal aborts (immediately if it already has). Returns a function that removes the listener;
 * call it when the work it guarded has finished.
 */
export function onAbort(signal: AbortSignal | undefined, fn: () => void): () => void {
  if (!signal) return () => undefined;
  if (signal.aborted) {
    fn();
    return () => undefined;
  }
  signal.addEventListener('abort', fn, { once: true });
  return () => signal.removeEventListener('abort', fn);
}
