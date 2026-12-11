import type { BeatData, BeatKind, RadioFacts } from '../types';
import { money, ordinal, plural, type Slots } from './grammar';

/** Broad families of beats; callers, news and ads pick lines per family. */
export type BeatClass = 'law' | 'chaos' | 'drive' | 'work' | 'misc';

const CLASS_OF: Record<BeatKind, BeatClass> = {
  busted: 'law',
  escaped: 'law',
  heat_up: 'law',
  crash_cop: 'law',
  crash_car: 'chaos',
  crash_building: 'chaos',
  crash_wall: 'chaos',
  props: 'chaos',
  big_air: 'drive',
  near_miss: 'drive',
  speeding: 'drive',
  gig_done: 'work',
  gig_failed: 'work',
  gig_started: 'work',
  car_stolen: 'misc',
  landmark: 'misc',
  district: 'misc',
  idle: 'misc',
  intro: 'misc',
  respray: 'law',
  fame_up: 'misc',
  recap: 'misc',
};

export function beatClass(kind: BeatKind): BeatClass {
  return CLASS_OF[kind];
}

/** Lower-cases the first letter so a beat can sit mid-sentence. */
function lowerFirst(s: string): string {
  return s.length ? s[0]!.toLowerCase() + s.slice(1) : s;
}

/** Strip a trailing period so {beat} can be followed by our own punctuation. */
function clause(s: string): string {
  return lowerFirst(s.trim().replace(/[.!?]+$/, ''));
}

/** Base slots that every segment can use: facts only, no beat data. */
export function factSlots(facts: RadioFacts): Slots {
  const r = facts.recap;
  const recap: Slots = r
    ? {
        gigs: r.gigsDone,
        gigsWord: r.gigsDone === 1 ? 'gig' : 'gigs',
        earned: money(r.cashEarned),
        topKmh: Math.round(r.topSpeedKmh),
        airS: Math.round(r.longestAirS * 10) / 10,
        props: r.propsSmashed,
        escapes: r.chasesEscaped,
        busts: r.busts,
        fameName: r.fameTierName,
        fameTier: r.fameTier,
        // The "If" slots are only set when the number is worth bragging about, so a template needing one is skipped otherwise.
        gigsIf: r.gigsDone > 0 ? r.gigsDone : undefined,
        propsIf: r.propsSmashed > 0 ? r.propsSmashed : undefined,
        escapesIf: r.chasesEscaped > 0 ? r.chasesEscaped : undefined,
        bustsIf: r.busts > 0 ? r.busts : undefined,
        airIf: r.longestAirS > 0 ? Math.round(r.longestAirS * 10) / 10 : undefined,
        best: r.highlights[0] ? clause(r.highlights[0]) : undefined,
        best2: r.highlights[1] ? clause(r.highlights[1]) : undefined,
      }
    : {};
  return {
    ...recap,
    alias: facts.playerAlias,
    name: facts.playerAlias.replace(/^the /i, ''),
    street: facts.street || undefined,
    district: facts.district || undefined,
    time: facts.timeOfDay || undefined,
    heat: facts.heat > 0 ? String(Math.ceil(facts.heat)) : undefined,
    cash: money(facts.cash),
    callback: facts.callbacks[0] ? clause(facts.callbacks[0]) : undefined,
  };
}

/** Slots for one beat: the structured data when present, plus the beat text itself. */
export function beatSlots(facts: RadioFacts, index = 0): Slots {
  const slots = factSlots(facts);
  const text = facts.beats[index];
  if (text) slots.beat = clause(text);
  const d: BeatData | undefined = facts.beatData?.[index];
  if (!d) return slots;
  if (d.street) slots.street = d.street;
  if (d.district) slots.district = d.district;
  slots.place = d.place;
  if (d.count !== undefined) slots.count = d.count;
  if (d.kmh !== undefined) slots.kmh = Math.round(d.kmh);
  if (d.seconds !== undefined) slots.seconds = Math.round(d.seconds * 10) / 10;
  if (d.amount !== undefined) slots.amount = money(d.amount);
  if (d.heat !== undefined) slots.heat = String(Math.ceil(d.heat));
  slots.model = d.model;
  slots.color = d.color;
  slots.title = d.title;
  if (d.thing) {
    const n = d.count ?? 1;
    slots.thing = d.thing;
    slots.things = plural(d.thing, n);
    slots.nthings = n === 1 ? `a ${d.thing}` : `${n} ${plural(d.thing, n)}`;
  }
  if (d.nth !== undefined && d.nth >= 2) slots.nth = ordinal(d.nth);
  return slots;
}

/** The beat family a request is about (drives caller / news / ad flavour). */
export function topClass(facts: RadioFacts): BeatClass | 'quiet' {
  const kind = facts.beatData?.[0]?.kind;
  if (kind) return beatClass(kind);
  return facts.beats.length > 0 ? 'misc' : 'quiet';
}

export function topKind(facts: RadioFacts): BeatKind | undefined {
  return facts.beatData?.[0]?.kind;
}
