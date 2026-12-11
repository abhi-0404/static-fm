/** Voice engine on the browser's built-in speechSynthesis. Zero download, mediocre but instant. */
import { hashString } from '../core/rng';
import type { RadioLine } from '../ai/types';
import { onAbort, readingTimeMs, type VoiceEngine } from './voiceShared';

interface Prosody {
  pitch: number;
  rate: number;
}

/** Distinct pitch and rate per role so the host, news, ads and callers sound like different people. */
export function prosodyFor(line: RadioLine): Prosody {
  const h = hashString(line.speaker);
  switch (line.voice) {
    case 'host':
      return { pitch: 0.7, rate: 0.92 };
    case 'news':
      return { pitch: 1.08, rate: 1.02 };
    case 'ad':
      return { pitch: 0.95, rate: 1.25 };
    case 'caller':
      return { pitch: 0.8 + (h % 7) * 0.12, rate: 1 + (h % 4) * 0.05 };
  }
}

const NAME_HINTS: Record<RadioLine['voice'], RegExp | null> = {
  host: /david|mark|george|james|daniel|alex|guy|male/i,
  news: /zira|susan|hazel|samantha|aria|jenny|female/i,
  ad: /guy|mark|david|ryan/i,
  caller: null,
};

/** Pick an English voice that fits the role; falls back to whatever the browser has. */
export function pickVoice(voices: SpeechSynthesisVoice[], line: RadioLine): SpeechSynthesisVoice | undefined {
  const english = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const pool = english.length > 0 ? english : voices;
  const hint = NAME_HINTS[line.voice];
  const hinted = hint ? pool.filter((v) => hint.test(v.name)) : [];
  const candidates = hinted.length > 0 ? hinted : pool;
  return candidates[hashString(line.speaker) % Math.max(1, candidates.length)];
}

export class BrowserVoice implements VoiceEngine {
  readonly name = 'browser';
  private finishCurrent: (() => void) | null = null;

  ready(): boolean {
    return typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
  }

  speak(line: RadioLine, signal?: AbortSignal): Promise<void> {
    if (!this.ready() || signal?.aborted) return Promise.resolve();
    this.stop();
    return new Promise<void>((resolve) => {
      const u = new SpeechSynthesisUtterance(line.text);
      const p = prosodyFor(line);
      u.pitch = p.pitch;
      u.rate = p.rate;
      const voice = pickVoice(speechSynthesis.getVoices(), line);
      if (voice) u.voice = voice;
      let done = false;
      const finish = (): void => {
        if (done) return;
        done = true;
        clearTimeout(safety);
        offAbort();
        if (this.finishCurrent === finish) this.finishCurrent = null;
        resolve();
      };
      // Some browsers never fire "end" (and may collect the utterance), so a timer always settles the promise.
      const safety = setTimeout(finish, readingTimeMs(line.text) * 1.8 + 4000);
      u.onend = finish;
      u.onerror = finish;
      this.finishCurrent = finish;
      const offAbort = onAbort(signal, () => {
        speechSynthesis.cancel();
        finish();
      });
      speechSynthesis.speak(u);
    });
  }

  stop(): void {
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    this.finishCurrent?.();
  }
}
