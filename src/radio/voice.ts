/** Voice engines for the radio: factory plus the "auto" and "off" behaviours. */
import type { RadioLine } from '../ai/types';
import { BrowserVoice } from './voiceBrowser';
import { sharedKokoroVoice, type KokoroVoice } from './voiceKokoro';
import { onAbort, readingTimeMs, type VoiceEngine } from './voiceShared';

export type { VoiceEngine } from './voiceShared';
export { readingTimeMs } from './voiceShared';

export type VoiceMode = 'auto' | 'kokoro' | 'browser' | 'off';

/** Subtitles only: "speaking" is waiting for as long as a person would take to read the line. */
class OffVoice implements VoiceEngine {
  readonly name = 'off';
  private timer: ReturnType<typeof setTimeout> | undefined;
  private finish: (() => void) | null = null;

  ready(): boolean {
    return true;
  }

  speak(line: RadioLine, signal?: AbortSignal): Promise<void> {
    this.stop();
    if (signal?.aborted) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const off = onAbort(signal, () => this.stop());
      this.finish = () => {
        off();
        resolve();
      };
      this.timer = setTimeout(() => this.stop(), readingTimeMs(line.text));
    });
  }

  stop(): void {
    clearTimeout(this.timer);
    const f = this.finish;
    this.finish = null;
    f?.();
  }
}

/**
 * Browser voice right away; Kokoro takes over once its model has loaded. If a Kokoro line fails or times out,
 * that line is spoken by the browser voice instead. After three failures in a row Kokoro reports not ready
 * (see KokoroVoice) and the browser voice is used for the rest of the session.
 */
export class UpgradingVoice implements VoiceEngine {
  private readonly browser = new BrowserVoice();
  private active: VoiceEngine = this.browser;

  constructor(private readonly kokoro: KokoroVoice, eager: boolean) {
    if (eager) this.startLoading();
  }

  get name(): string {
    return this.active.name;
  }

  ready(): boolean {
    return this.browser.ready() || this.kokoro.ready();
  }

  async speak(line: RadioLine, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return;
    this.startLoading();
    if (this.kokoro.ready()) {
      try {
        this.active = this.kokoro;
        await this.kokoro.speak(line, signal);
        return;
      } catch {
        this.active = this.browser;
      }
      if (signal?.aborted) return;
    }
    await this.browser.speak(line, signal);
  }

  stop(): void {
    this.browser.stop();
    this.kokoro.stop();
  }

  prefetch(lines: RadioLine[], signal?: AbortSignal): void {
    this.kokoro.prefetch(lines, signal);
  }

  private startLoading(): void {
    void this.kokoro.load();
  }
}

/**
 * Build the voice engine for a mode. 'auto' starts the Kokoro download the first time a line is spoken,
 * 'kokoro' starts it immediately, 'browser' never downloads anything, 'off' is subtitles only.
 */
export function createVoiceEngine(mode: VoiceMode, audioCtx?: AudioContext): VoiceEngine {
  switch (mode) {
    case 'off':
      return new OffVoice();
    case 'browser':
      return new BrowserVoice();
    case 'kokoro':
      return new UpgradingVoice(sharedKokoroVoice(audioCtx), true);
    case 'auto':
      return new UpgradingVoice(sharedKokoroVoice(audioCtx), false);
  }
}
