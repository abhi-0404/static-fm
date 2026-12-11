/** Tier C radio: builds a segment from the grammar pools, using only the facts in the request. */
import { Rng } from '../../core/rng';
import type { RadioFacts, RadioLine, RadioRequest, RadioSegment } from '../types';
import { AD_ANY, AD_BY_CLASS, AD_NAME } from './radioAd';
import { CALLER_NAMES, CALLER_SAYS, HOST_TO_CALLER } from './radioCaller';
import {
  DJ_ALSO,
  DJ_CALLBACK,
  DJ_FAME_UP,
  DJ_GENERIC,
  DJ_INTRO_OPEN,
  DJ_INTRO_TEASE,
  DJ_REACT,
  DJ_RECAP_BEST,
  DJ_RECAP_CLOSE,
  DJ_RECAP_OPEN,
  DJ_RECAP_STATS,
  DJ_RESPRAY,
  DJ_TAG,
  HOST_NAME,
} from './radioDj';
import { NEWS_FOLLOWUP, NEWS_HEADLINE, NEWS_NAME } from './radioNews';
import { TRAFFIC_ANY, TRAFFIC_HAZARD, TRAFFIC_NAME } from './radioTraffic';
import { Picker, fill, type Slots } from './grammar';
import { beatSlots, topClass, topKind, type BeatClass } from './slots';

const MAX_TEXT = 260;
const SAFE_LINE = 'You are listening to STATIC FM, eighty-eight point eight. Nothing to report, and that is the report.';

type Voice = RadioLine['voice'];

function clip(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= MAX_TEXT) return t;
  const cut = t.slice(0, MAX_TEXT - 1);
  const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return lastStop > 80 ? cut.slice(0, lastStop + 1) : `${cut.slice(0, MAX_TEXT - 4)}...`;
}

function line(speaker: string, voice: Voice, text: string | undefined): RadioLine[] {
  return text === undefined ? [] : [{ speaker, voice, text: clip(text) }];
}

/** The slots for the top beat, plus a second beat for "also" lines and a fallback beat from callbacks. */
function requestSlots(facts: RadioFacts): Slots {
  const slots = beatSlots(facts, 0);
  if (slots.beat === undefined && slots.callback !== undefined) slots.beat = slots.callback;
  const second = facts.beats[1];
  if (second) slots.beat2 = second.replace(/[.!?]+$/, '').replace(/^./, (c) => c.toLowerCase());
  return slots;
}

/** Beat family for caller / news / ad pools; 'quiet' when there is nothing to talk about. */
function family(facts: RadioFacts, slots: Slots): BeatClass | 'quiet' {
  if (slots.beat === undefined) return 'quiet';
  const top = topClass(facts);
  return top === 'quiet' ? 'misc' : top;
}

/** Stateful (for the no-repeat memory) generator of radio segments. */
export class RadioGrammar {
  private readonly picker = new Picker();

  generate(req: RadioRequest): RadioSegment {
    const rng = new Rng(req.seed);
    this.picker.noteAired(req.facts.recentLines);
    const slots = requestSlots(req.facts);
    const lines = this.compose(req, rng, slots);
    const usable = lines.length > 0 ? lines : line(HOST_NAME, 'host', SAFE_LINE);
    return { kind: req.kind, lines: usable.slice(0, 4), source: 'template' };
  }

  private compose(req: RadioRequest, rng: Rng, slots: Slots): RadioLine[] {
    switch (req.kind) {
      case 'dj':
        return this.dj(req.facts, rng, slots);
      case 'caller':
        return this.caller(req.facts, rng, slots);
      case 'news':
        return this.news(req.facts, rng, slots);
      case 'ad':
        return this.ad(req.facts, rng, slots);
      case 'traffic':
        return this.traffic(req.facts, rng, slots);
    }
  }

  private say(key: string, pool: readonly string[], rng: Rng, slots: Slots): string | undefined {
    return this.picker.line(key, pool, rng, slots);
  }

  private dj(facts: RadioFacts, rng: Rng, slots: Slots): RadioLine[] {
    const kind = topKind(facts) ?? 'idle';
    if (kind === 'intro') return this.intro(rng, slots);
    if (kind === 'recap') return this.recap(rng, slots);
    if (kind === 'fame_up') return this.fameUp(facts, rng, slots);
    const hasBeat = facts.beats.length > 0;
    const pool = hasBeat && !facts.beatData?.[0] ? DJ_GENERIC : kind === 'respray' ? [...DJ_RESPRAY, ...DJ_REACT.respray] : DJ_REACT[kind];
    const out = line(HOST_NAME, 'host', this.say(`dj:${hasBeat ? kind : 'idle'}`, pool, rng, slots));
    const roll = rng.next();
    if (slots.callback !== undefined && hasBeat && roll < 0.35) {
      out.push(...line(HOST_NAME, 'host', this.say('dj:callback', DJ_CALLBACK, rng, slots)));
    } else if (slots.beat2 !== undefined && roll < 0.6) {
      out.push(...line(HOST_NAME, 'host', this.say('dj:also', DJ_ALSO, rng, slots)));
    } else if (roll < 0.8) {
      out.push(...line(HOST_NAME, 'host', this.say('dj:tag', DJ_TAG, rng, slots)));
    }
    return out;
  }

  /** A fame tier-up: one or two lines reacting to the new tier name. */
  private fameUp(facts: RadioFacts, rng: Rng, slots: Slots): RadioLine[] {
    const tier = facts.beatData?.[0]?.count ?? 1;
    const pool = DJ_FAME_UP[tier] ?? DJ_REACT.fame_up;
    const out = line(HOST_NAME, 'host', this.say(`dj:fame_up:${tier}`, pool, rng, slots));
    if (rng.chance(0.5)) out.push(...line(HOST_NAME, 'host', this.say('dj:tag', DJ_TAG, rng, slots)));
    return out;
  }

  /** The closing monologue (2-4 lines): fame tier, a stat, the best moment (or a second stat), then the sign-off. */
  private recap(rng: Rng, slots: Slots): RadioLine[] {
    const out = line(HOST_NAME, 'host', this.say('dj:recap_open', DJ_RECAP_OPEN, rng, slots));
    out.push(...line(HOST_NAME, 'host', this.say('dj:recap_stats', DJ_RECAP_STATS, rng, slots)));
    const best = this.say('dj:recap_best', DJ_RECAP_BEST, rng, slots);
    out.push(...line(HOST_NAME, 'host', best ?? this.say('dj:recap_stats', DJ_RECAP_STATS, rng, slots)));
    out.push(...line(HOST_NAME, 'host', this.say('dj:recap_close', DJ_RECAP_CLOSE, rng, slots)));
    return out;
  }

  /** The session opener: a welcome with the time of day, then a tease aimed at the player. */
  private intro(rng: Rng, slots: Slots): RadioLine[] {
    return [
      ...line(HOST_NAME, 'host', this.say('dj:intro_open', DJ_INTRO_OPEN, rng, slots)),
      ...line(HOST_NAME, 'host', this.say('dj:intro_tease', DJ_INTRO_TEASE, rng, slots)),
    ];
  }

  private caller(facts: RadioFacts, rng: Rng, slots: Slots): RadioLine[] {
    const cls = family(facts, slots);
    const name = this.picker.pick('caller:name', CALLER_NAMES, rng, {}, false) ?? 'Anonymous';
    const says = this.say(`caller:says:${cls}`, CALLER_SAYS[cls], rng, slots);
    const reply = this.say(`caller:reply:${cls}`, HOST_TO_CALLER[cls], rng, slots);
    return [...line(name, 'caller', says), ...line(HOST_NAME, 'host', reply)];
  }

  private news(facts: RadioFacts, rng: Rng, slots: Slots): RadioLine[] {
    const cls = family(facts, slots);
    const out = line(NEWS_NAME, 'news', this.say(`news:${cls}`, NEWS_HEADLINE[cls], rng, slots));
    if (cls !== 'quiet' && rng.chance(0.7)) {
      out.push(...line(NEWS_NAME, 'news', this.say('news:followup', NEWS_FOLLOWUP, rng, slots)));
    }
    return out;
  }

  private ad(facts: RadioFacts, rng: Rng, slots: Slots): RadioLine[] {
    const cls = family(facts, slots);
    const pool = [...AD_BY_CLASS[cls], ...AD_ANY];
    const text = this.picker.pick('ad', pool, rng, slots);
    if (text === undefined) return [];
    return fill(text, slots).split(' || ').flatMap((part) => line(AD_NAME, 'ad', part));
  }

  private traffic(facts: RadioFacts, rng: Rng, slots: Slots): RadioLine[] {
    const kind = topKind(facts);
    const hazards = kind ? TRAFFIC_HAZARD[kind] : undefined;
    const hazard = hazards && rng.chance(0.65) ? this.say(`traffic:${kind}`, hazards, rng, slots) : undefined;
    const out = line(TRAFFIC_NAME, 'news', hazard ?? this.say('traffic:any', TRAFFIC_ANY, rng, slots));
    if (hazard !== undefined && rng.chance(0.5)) {
      out.push(...line(TRAFFIC_NAME, 'news', this.say('traffic:any', TRAFFIC_ANY, rng, slots)));
    }
    return out;
  }
}
