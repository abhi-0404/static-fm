/** Voice engines for the radio: factory plus the "auto" and "off" behaviours. */
import type { RadioLine } from '../ai/types';
import { BrowserVoice } from './voiceBrowser';
import { KokoroVoice } from './voiceKokoro';
import { readingTimeMs, type VoiceEngine } from './voiceShared';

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

  speak(line: RadioLine): Promise<void> {
    this.stop();
    return new Promise<void>((resolve) => {
      this.finish = resolve;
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
 * Browser voice right away; Kokoro takes over once its model has loaded. If Kokoro cannot load or a line
 * fails to synthesise, that line (and all later ones) still gets spoken by the browser voice.
 */
class UpgradingVoice implements VoiceEngine {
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

  async speak(line: RadioLine): Promise<void> {
    this.startLoading();
    if (this.kokoro.ready()) {
      try {
        this.active = this.kokoro;
        await this.kokoro.speak(line);
        return;
      } catch {
        this.active = this.browser;
      }
    }
    await this.browser.speak(line);
  }

  stop(): void {
    this.browser.stop();
    this.kokoro.stop();
  }

  prefetch(lines: RadioLine[]): void {
    this.kokoro.prefetch(lines);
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
      return new UpgradingVoice(new KokoroVoice(audioCtx), true);
    case 'auto':
      return new UpgradingVoice(new KokoroVoice(audioCtx), false);
  }
}
