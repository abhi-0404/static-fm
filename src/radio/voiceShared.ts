import type { RadioLine } from '../ai/types';

/** Speaks radio lines. Implementations never throw from speak() and always settle it. */
export interface VoiceEngine {
  readonly name: string;
  /** True when the engine can speak right now (model loaded, API present). */
  ready(): boolean;
  /** Speak one line. Resolves when it is finished (or interrupted, or a safety timeout fired). */
  speak(line: RadioLine): Promise<void>;
  /** Cut off whatever is being spoken. */
  stop(): void;
  /** Optional: start synthesising upcoming lines in the background so playback has no gaps. */
  prefetch?(lines: RadioLine[]): void;
}

/** How long a line takes to read silently (subtitles only mode): about 15 characters per second, min 1.6 s. */
export function readingTimeMs(text: string): number {
  return Math.max(1600, Math.round((text.length / 15) * 1000));
}
