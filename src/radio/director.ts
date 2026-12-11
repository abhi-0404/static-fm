/**
 * RadioDirector: the editor of STATIC FM.
 * Listens to game events, scores them, folds bursts into one beat ("4 hydrants in 10 s"), keeps older beats
 * for callbacks, and decides WHEN to go on air: big moments interrupt within ~1.5 s, otherwise a filler
 * (ad, traffic, caller, news, chatter) every 35-60 s. It asks the AIRouter for the words; the station plays them.
 * The very first update airs a short session intro (welcome, time of day, a tease about the player).
 */
import type { AIRouter } from '../ai/router';
import type { BeatData, RadioFacts, RadioSegment, RecapFacts, SegmentKind } from '../ai/types';
import { Rng, hashString } from '../core/rng';
import type { EventOf, GameEvent } from '../core/events';
import { NightClock } from '../game/night';
import type { SimApi } from '../sim/types';
import {
  BASE_SALIENCE,
  DEFAULT_ALIAS,
  HIGH_SALIENCE,
  aliasFromCar,
  beatFromEvent,
  nearMissSalience,
  phrase,
  propBurstSalience,
  toKmh,
  type Beat,
} from './beats';

/** A finished segment on its way to the station queue. */
export interface DirectedSegment {
  segment: RadioSegment;
  /** Salience of the most important beat in it (0 for fillers). */
  salience: number;
  /** True for high-salience segments: they jump the queue and are never dropped as stale. */
  urgent: boolean;
  /** Sim time the request was made. */
  createdAt: number;
  /**
   * True when the segment is about the player: it carries beats from real events. False for the intro, a fame
   * tier-up shout-out, the sign-off, and fillers that had nothing to talk about. Fame only accrues for these.
   */
  about: boolean;
  /** Set for the station's own announcements: the session intro, a fame tier-up, the closing monologue. */
  special?: SpecialKind;
  /** Set on the copy that is re-aired after a pause, so the station does not count it twice. */
  reaired?: boolean;
}

/** Announcements the station makes itself, not scored from an event. */
export type SpecialKind = 'intro' | 'fame_up' | 'recap';

type SpecialRequest =
  | { kind: 'fame_up'; tier: number; tierName: string }
  | { kind: 'recap'; recap: RecapFacts; resolve: (d: DirectedSegment) => void };

const URGENT_DELAY_S = 1.2;
const URGENT_SPACING_S = 4;
const BURST_WINDOW_S = 10;
const FRESH_S = 40;
const CALLBACK_MAX_AGE_S = 900;
const FILLER_MIN_S = 35;
const FILLER_MAX_S = 60;
const SOFT_SALIENCE = 4;
const SOFT_SPACING_S = 10;
const SOFT_DELAY_S = 3;
const MAX_BEATS = 60;
/** The intro must be on air within about 2 s, so a slow remote tier is cut off early and the template answers. */
const INTRO_MAX_AI_MS = 1500;
/** The closing monologue must land well inside the app's sign-off window, so a slow model falls back to templates. */
const RECAP_MAX_AI_MS = 4000;

export interface DirectorOptions {
  /** Air the session intro on the first update (default true). */
  intro?: boolean;
  /** In-world time string for a sim time (default: the standard night, as the sky shows it). */
  clock?: (simTime: number) => string;
}

type Listener = (d: DirectedSegment) => void;

export class RadioDirector {
  alias = DEFAULT_ALIAS;
  private aliasLocked = false;
  private readonly beats: Beat[] = [];
  private nextBeatId = 1;
  private readonly tallies = new Map<string, number>();
  private readonly listeners = new Set<Listener>();
  private readonly rng: Rng;
  private readonly offEvents: () => void;
  private urgentAt: number | null = null;
  private nextFillerAt: number;
  private lastRequestAt = Number.NEGATIVE_INFINITY;
  private lastKind: SegmentKind | null = null;
  private inflight = false;
  private requestCount = 0;
  private recentLines: string[] = [];
  private lastSpeeding = Number.NEGATIVE_INFINITY;
  private readonly lastLandmark = new Map<string, number>();
  private introPending: boolean;
  private readonly specials: SpecialRequest[] = [];
  private readonly clock: (simTime: number) => string;

  constructor(private readonly sim: SimApi, private readonly ai: AIRouter, opts: DirectorOptions = {}) {
    this.introPending = opts.intro ?? true;
    const night = new NightClock();
    this.clock = opts.clock ?? ((t) => night.timeString(t));
    this.rng = new Rng(hashString(`radio:${sim.state.world.seed}`));
    this.nextFillerAt = sim.state.time + this.rng.range(6, 12);
    this.offEvents = sim.events.onAny((e) => this.onEvent(e));
  }

  /** Subscribe to finished segments. Returns an unsubscribe function. */
  onSegment(cb: Listener): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Stop listening to the sim. */
  dispose(): void {
    this.offEvents();
    this.listeners.clear();
  }

  /** The station tells us what actually went on air, so the model can avoid repeating itself. */
  markAired(d: DirectedSegment): void {
    this.recentLines = [...this.recentLines, ...d.segment.lines.map((l) => l.text)].slice(-6);
  }

  /** Ask for an urgent DJ segment reacting to a new fame tier. Fired on the next update, after anything in flight. */
  requestFameUp(tier: number, tierName: string): void {
    this.specials.push({ kind: 'fame_up', tier, tierName });
  }

  /**
   * Ask for the closing monologue (an urgent 2-4 line "dj" segment built from the night's recap facts).
   * Resolves with the finished segment; it never rejects and never hangs once update() is being called.
   */
  requestRecap(recap: RecapFacts): Promise<DirectedSegment> {
    // The night is over: pending fame_up reactions would be dropped anyway, so the recap goes straight to the front.
    for (let i = this.specials.length - 1; i >= 0; i--) if (this.specials[i].kind === 'fame_up') this.specials.splice(i, 1);
    return new Promise((resolve) => this.specials.unshift({ kind: 'recap', recap, resolve }));
  }

  /** Beats nobody has talked about yet, newest and most important first. */
  pendingBeats(): Beat[] {
    const now = this.sim.state.time;
    return this.beats
      .filter((b) => !b.used && now - b.t <= FRESH_S)
      .sort((a, b) => b.salience - a.salience || b.t - a.t);
  }

  /**
   * Call every frame. `queueDepth` is how many segments the station still has queued or playing:
   * fillers wait for an empty queue, urgent moments do not.
   */
  update(_dt: number, queueDepth = 0): void {
    const now = this.sim.state.time;
    if (this.inflight) return;
    if (this.introPending) {
      this.introPending = false;
      this.request('dj', true, true);
      return;
    }
    const special = this.specials.shift();
    if (special) {
      this.request('dj', true, false, special);
      return;
    }
    if (this.urgentAt !== null) {
      if (now < this.urgentAt) return;
      this.urgentAt = null;
      if (this.pendingBeats().some((b) => b.salience >= HIGH_SALIENCE)) this.request(this.urgentKind(), true);
      return;
    }
    if (queueDepth > 0) return;
    const pending = this.pendingBeats();
    const top = pending[0];
    if (top && top.salience >= SOFT_SALIENCE && now - top.t >= SOFT_DELAY_S && now - this.lastRequestAt >= SOFT_SPACING_S) {
      this.request('dj', false);
    } else if (now >= this.nextFillerAt) {
      this.request(this.pickFiller(pending.length > 0), false);
    }
  }

  // ---------- events ----------

  private onEvent(e: GameEvent): void {
    if (e.type === 'car_taken' && !this.aliasLocked) {
      this.alias = aliasFromCar(e.model, e.color);
      this.aliasLocked = true;
    }
    switch (e.type) {
      case 'prop_smashed':
        return this.addProp(e);
      case 'near_miss':
        return this.addNearMiss(e);
      case 'speeding':
        if (e.t - this.lastSpeeding < 20) return;
        this.lastSpeeding = e.t;
        return this.addBeat({ kind: 'speeding', street: e.street, kmh: toKmh(e.speed) }, 2, e.t);
      case 'landmark_visited':
        if (e.t - (this.lastLandmark.get(e.landmarkId) ?? -999) < 120) return;
        this.lastLandmark.set(e.landmarkId, e.t);
        break;
      default:
        break;
    }
    const beat = beatFromEvent(e);
    if (beat) this.addBeat(beat.data, beat.salience, e.t);
  }

  private addProp(e: EventOf<'prop_smashed'>): void {
    const thing = e.prop.replace('_', ' ');
    const tallyKey = `${thing}@${e.street}`;
    const total = (this.tallies.get(tallyKey) ?? 0) + 1;
    this.tallies.set(tallyKey, total);
    const burst = this.beats.find(
      (b) => b.kind === 'props' && !b.used && b.data.thing === thing && b.data.street === e.street && e.t - b.t <= BURST_WINDOW_S,
    );
    if (burst) {
      burst.data.count = (burst.data.count ?? 1) + 1;
      burst.data.nth = total;
      burst.t = e.t;
      burst.salience = propBurstSalience(burst.data.count);
      this.considerUrgent(burst);
      return;
    }
    this.addBeat({ kind: 'props', street: e.street, thing, count: 1, nth: total }, propBurstSalience(1), e.t);
  }

  private addNearMiss(e: EventOf<'near_miss'>): void {
    const kmh = toKmh(e.speed);
    const burst = this.beats.find((b) => b.kind === 'near_miss' && !b.used && e.t - b.t <= BURST_WINDOW_S);
    if (burst) {
      burst.data.count = (burst.data.count ?? 1) + 1;
      burst.data.kmh = Math.max(burst.data.kmh ?? 0, kmh);
      burst.t = e.t;
      burst.salience = nearMissSalience(burst.data.count);
      return;
    }
    this.addBeat({ kind: 'near_miss', street: e.street, kmh, count: 1 }, nearMissSalience(1), e.t);
  }

  private addBeat(data: BeatData, salience: number, t: number): void {
    const beat: Beat = { id: this.nextBeatId++, kind: data.kind, salience, t, data, used: false };
    this.beats.push(beat);
    while (this.beats.length > MAX_BEATS) this.beats.shift();
    this.considerUrgent(beat);
  }

  private considerUrgent(beat: Beat): void {
    if (beat.salience < HIGH_SALIENCE || this.urgentAt !== null) return;
    const spacing = beat.salience >= 9 ? 0 : URGENT_SPACING_S;
    this.urgentAt = Math.max(beat.t + URGENT_DELAY_S, this.lastRequestAt + spacing);
  }

  // ---------- requests ----------

  private urgentKind(): SegmentKind {
    const top = this.pendingBeats()[0];
    const newsworthy = top && (top.kind === 'busted' || top.kind === 'escaped' || top.kind === 'gig_done');
    return newsworthy && this.rng.chance(0.3) ? 'news' : 'dj';
  }

  private pickFiller(hasFresh: boolean): SegmentKind {
    const hasHistory = this.beats.length > 0;
    const weights: [SegmentKind, number][] = [
      ['dj', hasFresh ? 5 : 2],
      ['caller', hasHistory ? 3 : 0],
      ['news', hasFresh ? 3 : 2],
      ['ad', 3],
      ['traffic', 2],
    ];
    const open = weights.filter(([k, w]) => w > 0 && k !== this.lastKind);
    const total = open.reduce((sum, [, w]) => sum + w, 0);
    let roll = this.rng.next() * total;
    for (const [kind, w] of open) if ((roll -= w) < 0) return kind;
    return 'dj';
  }

  private request(kind: SegmentKind, urgent: boolean, intro = false, special?: SpecialRequest): void {
    const now = this.sim.state.time;
    const announcing = intro || special !== undefined;
    // Announcements never consume the pending beats: the player's next real moment is still waiting for its own segment.
    const included = announcing ? [] : this.pendingBeats().slice(0, 3);
    const facts = this.buildFacts(included, now);
    let specialKind: SpecialKind | undefined;
    if (intro) {
      // The opener is not about anything the player did: it carries a single "intro" beat and no callbacks.
      const data: BeatData = { kind: 'intro' };
      facts.beats = [phrase(data, this.alias)];
      facts.beatData = [data];
      facts.callbacks = [];
      specialKind = 'intro';
    } else if (special?.kind === 'fame_up') {
      const data: BeatData = { kind: 'fame_up', title: special.tierName, count: special.tier };
      facts.beats = [phrase(data, this.alias)];
      facts.beatData = [data];
      specialKind = 'fame_up';
    } else if (special?.kind === 'recap') {
      const data: BeatData = { kind: 'recap' };
      facts.beats = [phrase(data, this.alias)];
      facts.beatData = [data];
      facts.callbacks = [];
      facts.recap = special.recap;
      specialKind = 'recap';
    }
    const narrates = kind === 'dj' || kind === 'news';
    for (const b of narrates ? included : included.slice(0, 1)) b.used = true;
    this.lastRequestAt = now;
    this.lastKind = kind;
    this.nextFillerAt = now + this.rng.range(FILLER_MIN_S, FILLER_MAX_S);
    this.inflight = true;
    const seed = hashString(`${this.sim.state.world.seed}:${++this.requestCount}`);
    const salience = specialKind && specialKind !== 'intro' ? BASE_SALIENCE[specialKind] : (included[0]?.salience ?? 0);
    const about = !announcing && included.length > 0;
    this.ai
      .radio({ kind, facts, seed }, intro ? { maxMs: INTRO_MAX_AI_MS } : specialKind === 'recap' ? { maxMs: RECAP_MAX_AI_MS } : undefined)
      .then((segment) => {
        const d: DirectedSegment = { segment, salience, urgent, createdAt: now, about, special: specialKind };
        for (const cb of this.listeners) cb(d);
        if (special?.kind === 'recap') special.resolve(d);
      })
      .catch((err) => {
        console.error('[RadioDirector] segment request failed', err);
        if (special?.kind === 'recap') special.resolve(this.fallbackRecap(now));
      })
      .finally(() => {
        this.inflight = false;
      });
  }

  /** Used only if the router itself fails (it never should): a plain sign-off so the night can still end. */
  private fallbackRecap(now: number): DirectedSegment {
    const segment: RadioSegment = {
      kind: 'dj',
      lines: [{ speaker: 'Dusty Velour', voice: 'host', text: 'That is the night, Port Halcyon. This was STATIC FM, eighty-eight point eight. Goodnight.' }],
      source: 'template',
    };
    return { segment, salience: BASE_SALIENCE.recap, urgent: true, createdAt: now, about: false, special: 'recap' };
  }

  private buildFacts(included: Beat[], now: number): RadioFacts {
    const s = this.sim.state;
    const seen = new Set(included.map((b) => b.id));
    const callbacks: string[] = [];
    for (const b of [...this.beats].reverse()) {
      if (seen.has(b.id) || b.salience < 3 || now - b.t > CALLBACK_MAX_AGE_S) continue;
      if (!b.used && now - b.t <= FRESH_S) continue;
      const text = phrase(b.data, this.alias);
      if (!callbacks.includes(text)) callbacks.push(text);
      if (callbacks.length === 3) break;
    }
    return {
      beats: included.map((b) => phrase(b.data, this.alias)),
      beatData: included.map((b) => ({ ...b.data })),
      callbacks,
      heat: s.player.heat,
      cash: s.player.cash,
      district: s.district,
      street: s.street,
      timeOfDay: this.clock(s.time),
      playerAlias: this.alias,
      recentLines: [...this.recentLines],
    };
  }
}
