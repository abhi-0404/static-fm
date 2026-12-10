/**
 * RadioStation: the thing the UI and audio mixer talk to.
 * Owns the director, queues finished segments, plays them one line at a time through a VoiceEngine
 * (never overlapping), and exposes `ducking` so the music can dip while someone talks.
 */
import type { AIRouter } from '../ai/router';
import type { RadioLine, RadioSegment, SegmentKind, TierId } from '../ai/types';
import type { SimApi } from '../sim/types';
import { RadioDirector, type DirectedSegment } from './director';
import { readingTimeMs, type VoiceEngine } from './voiceShared';

/** A line as it goes on air: the text plus where it came from, for subtitles and the debug overlay. */
export type AiredLine = RadioLine & { segment: SegmentKind; source: TierId; at: number };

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
  private token = 0;
  private enabled = true;
  private duck = 0;
  private wake: (() => void) | null = null;

  constructor(private readonly sim: SimApi, ai: AIRouter, private voice: VoiceEngine) {
    this.director = new RadioDirector(sim, ai);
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

  /** Call every frame with the frame time in seconds. */
  update(dt: number): void {
    if (this.enabled) {
      this.director.update(dt, this.queue.length);
      if (!this.current) this.playNext();
    }
    const target = this.current && this.enabled ? 1 : 0;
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

  /** Swap the voice engine (settings menu). Whatever is speaking is cut off. */
  setVoice(v: VoiceEngine): void {
    this.voice.stop();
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

  /** Cut the current segment short. */
  skip(): void {
    this.token++;
    this.current = null;
    this.voice.stop();
    this.wake?.();
  }

  /** Stop listening to the sim (scene teardown). */
  dispose(): void {
    this.skip();
    this.director.dispose();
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
    this.current = d;
    this.emit(this.segmentListeners, d.segment);
    this.voice.prefetch?.(d.segment.lines);
    for (const line of d.segment.lines) {
      if (token !== this.token) return;
      this.emit(this.lineListeners, { ...line, segment: d.segment.kind, source: d.segment.source, at: this.sim.state.time });
      await Promise.all([this.voice.speak(line).catch(() => undefined), this.dwell(readingTimeMs(line.text) * 0.6)]);
    }
    if (token !== this.token) return;
    this.current = null;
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
