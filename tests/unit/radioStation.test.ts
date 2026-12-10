import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AIRouter } from '../../src/ai/router';
import type { RadioLine, RadioRequest, RadioSegment } from '../../src/ai/types';
import type { DirectedSegment } from '../../src/radio/director';
import { RadioStation, type AiredLine } from '../../src/radio/station';
import { createVoiceEngine, readingTimeMs } from '../../src/radio/voice';
import type { VoiceEngine } from '../../src/radio/voiceShared';
import { emit, makeSim } from './aiFakes';

/** A voice that "speaks" for a fixed time and records overlaps. */
class FakeVoice implements VoiceEngine {
  readonly name = 'fake';
  spoken: string[] = [];
  active = 0;
  maxActive = 0;
  stops = 0;
  private resolveCurrent: (() => void) | null = null;
  ready = () => true;
  speak(line: RadioLine): Promise<void> {
    this.spoken.push(line.text);
    this.maxActive = Math.max(this.maxActive, ++this.active);
    return new Promise<void>((resolve) => {
      const t = setTimeout(done, 1000);
      const self = this;
      function done(): void {
        clearTimeout(t);
        self.active--;
        self.resolveCurrent = null;
        resolve();
      }
      this.resolveCurrent = done;
    });
  }
  stop(): void {
    this.stops++;
    this.resolveCurrent?.();
  }
}

const segment = (text: string, kind: RadioSegment['kind'] = 'dj'): RadioSegment => ({
  kind,
  lines: [
    { speaker: 'Dusty Velour', voice: 'host', text: `${text} one` },
    { speaker: 'Dusty Velour', voice: 'host', text: `${text} two` },
  ],
  source: 'template',
});

function setup() {
  const sim = makeSim();
  const ai = {
    radio: vi.fn(async (req: RadioRequest) => segment(`ai ${req.kind}`, req.kind)),
  } as unknown as AIRouter;
  const voice = new FakeVoice();
  const station = new RadioStation(sim, ai, voice);
  const lines: AiredLine[] = [];
  station.onLine((l) => lines.push(l));
  /** Push a ready-made segment into the station queue. */
  const inject = (d: Partial<DirectedSegment> & { segment: RadioSegment }) =>
    (station as unknown as { enqueue(d: DirectedSegment): void }).enqueue({ salience: 0, urgent: false, createdAt: sim.state.time, ...d });
  const advance = async (ms: number) => {
    for (let i = 0; i < ms / 100; i++) {
      sim.state.time += 0.1;
      station.update(0.1);
      await vi.advanceTimersByTimeAsync(100);
    }
  };
  return { sim, ai, voice, station, lines, inject, advance };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('RadioStation', () => {
  it('plays queued segments line by line, in order, never overlapping', async () => {
    const { voice, lines, inject, advance } = setup();
    inject({ segment: segment('A') });
    inject({ segment: segment('B') });
    await advance(8000);
    expect(voice.spoken).toEqual(['A one', 'A two', 'B one', 'B two']);
    expect(voice.maxActive).toBe(1);
    expect(lines.map((l) => l.text)).toEqual(voice.spoken);
    expect(lines[0]).toMatchObject({ segment: 'dj', source: 'template', speaker: 'Dusty Velour' });
  });

  it('lets an urgent segment jump ahead of waiting ones', async () => {
    const { voice, inject, advance } = setup();
    inject({ segment: segment('A') });
    await advance(200);
    inject({ segment: segment('B') });
    inject({ segment: segment('URGENT'), urgent: true });
    await advance(9000);
    expect(voice.spoken).toEqual(['A one', 'A two', 'URGENT one', 'URGENT two', 'B one', 'B two']);
  });

  it('drops segments that waited more than 20 s, unless urgent', async () => {
    const { sim, voice, inject, advance } = setup();
    inject({ segment: segment('OLD'), createdAt: sim.state.time - 25 });
    inject({ segment: segment('OLDURGENT'), createdAt: sim.state.time - 25, urgent: true });
    inject({ segment: segment('FRESH') });
    await advance(9000);
    expect(voice.spoken.some((t) => t.startsWith('OLD one'))).toBe(false);
    expect(voice.spoken).toContain('OLDURGENT one');
    expect(voice.spoken).toContain('FRESH one');
  });

  it('ducks the music while talking and releases afterwards', async () => {
    const { station, inject, advance } = setup();
    expect(station.ducking).toBe(0);
    inject({ segment: segment('A') });
    await advance(1000);
    expect(station.ducking).toBe(1);
    await advance(8000);
    expect(station.ducking).toBeLessThan(0.05);
    expect(station.ducking).toBeGreaterThanOrEqual(0);
  });

  it('skip() cuts the current segment short and moves on', async () => {
    const { station, voice, inject, advance } = setup();
    inject({ segment: segment('A') });
    inject({ segment: segment('B') });
    await advance(500);
    station.skip();
    await advance(3000);
    expect(voice.spoken).not.toContain('A two');
    expect(voice.spoken).toContain('B one');
    expect(voice.stops).toBeGreaterThan(0);
  });

  it('setEnabled(false) silences and clears the queue; nothing airs until re-enabled', async () => {
    const { station, voice, inject, advance } = setup();
    inject({ segment: segment('A') });
    inject({ segment: segment('B') });
    await advance(300);
    station.setEnabled(false);
    await advance(3000);
    expect(voice.spoken).toEqual(['A one']);
    inject({ segment: segment('C') });
    await advance(3000);
    expect(voice.spoken).toEqual(['A one']);
    station.setEnabled(true);
    inject({ segment: segment('D') });
    await advance(3000);
    expect(voice.spoken).toContain('D one');
  });

  it('setVoice swaps the engine', async () => {
    const { station, voice, inject, advance } = setup();
    const other = new FakeVoice();
    station.setVoice(other);
    expect(voice.stops).toBe(1);
    inject({ segment: segment('A') });
    await advance(3000);
    expect(other.spoken).toContain('A one');
    expect(voice.spoken).toHaveLength(0);
  });

  it('survives a voice that rejects and a subtitle listener that throws', async () => {
    const { station, voice, inject, advance, lines } = setup();
    voice.speak = () => Promise.reject(new Error('tts exploded'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    station.onLine(() => {
      throw new Error('ui bug');
    });
    inject({ segment: segment('A') });
    await advance(6000);
    expect(lines).toHaveLength(2);
    err.mockRestore();
  });

  it('goes on air by itself: a bust becomes an urgent DJ segment that is voiced', async () => {
    const { sim, ai, voice, station, advance } = setup();
    const segments: string[] = [];
    station.onSegment((s) => segments.push(s.kind));
    emit(sim, { type: 'chase_ended', t: 0.1, outcome: 'busted', duration: 20, street: 'Noodle Street' });
    await advance(5000);
    expect(ai.radio).toHaveBeenCalled();
    expect(voice.spoken.length).toBeGreaterThan(0);
    expect(segments.length).toBeGreaterThan(0);
    expect(station.playerAlias).toBe('the Mystery Motorist');
  });
});

describe('voice engines', () => {
  it('off mode resolves after the reading time and stop() resolves early', async () => {
    const voice = createVoiceEngine('off');
    expect(voice.name).toBe('off');
    const line: RadioLine = { speaker: 'Dusty Velour', voice: 'host', text: 'A line that is long enough to take a moment to read out loud.' };
    let done = false;
    void voice.speak(line).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(readingTimeMs(line.text) - 10);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(20);
    expect(done).toBe(true);
    let early = false;
    void voice.speak(line).then(() => (early = true));
    voice.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(early).toBe(true);
  });

  it('browser mode degrades to a no-op when speechSynthesis does not exist (Node)', async () => {
    const voice = createVoiceEngine('browser');
    expect(voice.ready()).toBe(false);
    await expect(voice.speak({ speaker: 'x', voice: 'news', text: 'hello there' })).resolves.toBeUndefined();
  });

  it('every mode builds an engine without touching the network', () => {
    for (const mode of ['auto', 'browser', 'off'] as const) expect(createVoiceEngine(mode).name).toBeTruthy();
  });
});
