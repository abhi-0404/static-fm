/**
 * RadioStation: the thing the UI and audio mixer talk to.
 * Owns the director, queues finished segments, plays them one line at a time through a VoiceEngine
 * (never overlapping), and exposes `ducking` so the music can dip while someone talks.
 *
 * Every line is spoken with an AbortSignal. skip(), setVoice(), setEnabled(false), setPaused(true) and dispose()
 * abort it, so a line that is still being synthesised can never start playing after the segment was cut.
 */
import type { AIRouter } from '../ai/router';
import type { RadioLine, RadioSegment, SegmentKind, TierId } from '../ai/types';
import type { SimApi } from '../sim/types';
import { HIGH_SALIENCE } from './beats';
import { RadioDirector, type DirectedSegment } from './director';
import { readingTimeMs, type VoiceEngine } from './voiceShared';

/** A line as it goes on air: the text plus where it came from, for subtitles and the debug overlay. */
export type AiredLine = RadioLine & { segment: SegmentKind; source: TierId; at: number };

export interface RadioStationOptions {
  /** Air the opening "welcome to STATIC FM" segment on the first update (default true). */
  intro?: boolean;
}

/** Non-urgent segments older than this (sim seconds) are dropped instead of aired. */
const STALE_AFTER_S = 20;
const DUCK_ATTACK_PER_S = 6;
const DUCK_RELEASE_PER_S = 1.5;

export class RadioStation {
  private readonly director: RadioDirector;
  private readonly queue: DirectedSegment[] = [];
  private readonly lineListeners = new Set<(l: AiredLine) => void>();
  private readonly segmentListeners = new Set<(s: RadioSegment) => void>();
  private current: DirectedSegment | null = null;
  /** Index (in `current.segment.lines`) of the line being spoken. */
  private currentLine = 0;
  private abort: AbortController | null = null;
  private token = 0;
  private enabled = true;
  private paused = false;
  /** The segment (from the interrupted line on) that pause cut off; re-aired on resume only if it was high salience. */
  private interrupted: DirectedSegment | null = null;
  private duck = 0;
  private wake: (() => void) | null = null;

  constructor(private readonly sim: SimApi, ai: AIRouter, private voice: VoiceEngine, opts: RadioStationOptions = {}) {
    this.director = new RadioDirector(sim, ai, { intro: opts.intro ?? true });
    this.director.onSegment((d) => this.enqueue(d));
  }

  /** How much the music should dip right now: 0 (full volume) to 1 (fully ducked). Eased, safe to read every frame. */
  get ducking(): number {
    return this.duck;
  }

  /** Name of the running alias, handy for the HUD. */
  get playerAlias(): string {
    return this.director.alias;
  }

  /** True while setPaused(true) is in effect. */
  get isPaused(): boolean {
    return this.paused;
  }

  /** Call every frame with the frame time in seconds. While paused only the ducking eases out; nothing new airs. */
  update(dt: number): void {
    if (this.enabled && !this.paused) {
      this.director.update(dt, this.queue.length);
      if (!this.current) this.playNext();
    }
    const target = this.current && this.enabled && !this.paused ? 1 : 0;
    const rate = target > this.duck ? DUCK_ATTACK_PER_S : DUCK_RELEASE_PER_S;
    this.duck = target > this.duck ? Math.min(target, this.duck + rate * dt) : Math.max(target, this.duck - rate * dt);
  }

  /** Subscribe to every line as it goes on air (subtitles). */
  onLine(cb: (l: AiredLine) => void): () => void {
    this.lineListeners.add(cb);
    return () => this.lineListeners.delete(cb);
  }

  /** Subscribe to segments as they start airing (station jingle, ticker, debug). */
  onSegment(cb: (s: RadioSegment) => void): () => void {
    this.segmentListeners.add(cb);
    return () => this.segmentListeners.delete(cb);
  }

  /** Swap the voice engine (settings menu). Whatever is speaking is cut off and its segment ends. */
  setVoice(v: VoiceEngine): void {
    this.cancelCurrent();
    this.interrupted = null;
    this.voice = v;
  }

  /** Turn the whole station on or off. Off silences it and clears the queue. */
  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) {
      this.queue.length = 0;
      this.skip();
    }
  }

  /**
   * Pause or resume the station (call from the pause menu / menus that stop the game).
   * Pausing stops the current voice line immediately (audio and browser speech), holds the queue and stops
   * update() from airing anything, including segments whose AI request finishes while paused.
   * Resuming re-airs the interrupted line (and the rest of its segment) only if the segment's salience was high
   * (HIGH_SALIENCE or more); otherwise it just continues with the next queued segment.
   */
  setPaused(paused: boolean): void {
    if (paused === this.paused) return;
    this.paused = paused;
    if (paused) {
      const cur = this.current;
      if (cur) this.interrupted = { ...cur, segment: { ...cur.segment, lines: cur.segment.lines.slice(this.currentLine) } };
      this.cancelCurrent();
      return;
    }
    const again = this.interrupted;
    this.interrupted = null;
    if (again && this.enabled && again.salience >= HIGH_SALIENCE && again.segment.lines.length > 0) {
      this.queue.unshift({ ...again, urgent: true, createdAt: this.sim.state.time });
    }
  }

  /** Cut the current segment short. */
  skip(): void {
    this.interrupted = null;
    this.cancelCurrent();
  }

  /** Stop listening to the sim (scene teardown). */
  dispose(): void {
    this.skip();
    this.director.dispose();
  }

  /** Abort whatever is airing: invalidates the segment loop, aborts the line's signal, silences the voice. */
  private cancelCurrent(): void {
    this.token++;
    this.current = null;
    this.abort?.abort();
    this.abort = null;
    this.voice.stop();
    this.wake?.();
  }

  private enqueue(d: DirectedSegment): void {
    if (!this.enabled) return;
    if (d.urgent) {
      const firstPlain = this.queue.findIndex((q) => !q.urgent);
      this.queue.splice(firstPlain < 0 ? this.queue.length : firstPlain, 0, d);
    } else {
      this.queue.push(d);
    }
  }

  private playNext(): void {
    const now = this.sim.state.time;
    let next = this.queue.shift();
    while (next && !next.urgent && now - next.createdAt > STALE_AFTER_S) next = this.queue.shift();
    if (next) void this.air(next);
  }

  private async air(d: DirectedSegment): Promise<void> {
    const token = ++this.token;
    const abort = new AbortController();
    this.abort = abort;
    const { signal } = abort;
    this.current = d;
    this.currentLine = 0;
    this.emit(this.segmentListeners, d.segment);
    this.voice.prefetch?.(d.segment.lines, signal);
    for (let i = 0; i < d.segment.lines.length; i++) {
      if (token !== this.token) return;
      const line = d.segment.lines[i]!;
      this.currentLine = i;
      this.emit(this.lineListeners, { ...line, segment: d.segment.kind, source: d.segment.source, at: this.sim.state.time });
      await Promise.all([this.voice.speak(line, signal).catch(() => undefined), this.dwell(readingTimeMs(line.text) * 0.6)]);
    }
    if (token !== this.token) return;
    this.current = null;
    this.abort = null;
    this.director.markAired(d);
  }

  /** Keep subtitles up long enough to read even if the voice finished instantly; skip() wakes it early. */
  private dwell(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const finish = (): void => {
        clearTimeout(timer);
        if (this.wake === finish) this.wake = null;
        resolve();
      };
      const timer = setTimeout(finish, ms);
      this.wake = finish;
    });
  }

  private emit<T>(listeners: Set<(x: T) => void>, value: T): void {
    for (const cb of listeners) {
      try {
        cb(value);
      } catch (err) {
        console.error('[RadioStation] listener failed', err);
      }
    }
  }
}
