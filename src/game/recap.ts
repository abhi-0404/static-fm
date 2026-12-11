/**
 * The night recap ("YOUR NIGHT ON STATIC FM"): pure assembly of the card data from what actually happened.
 * Inputs are facts only (the session's events, the lines that went on air, the sim's run stats, fame), so the
 * same night always produces the same card, and nothing on it can be made up.
 */
import type { RecapFacts, SegmentKind } from '../ai/types';
import type { GameEvent } from '../core/events';
import { beatFromEvent, phrase, propBurstSalience, toKmh } from '../radio/beats';
import type { SimStats } from '../sim/types';
import type { AiredLineView } from '../ui/contracts';
import type { FameSnapshot } from './fame';

export const RECAP_TITLE = 'YOUR NIGHT ON STATIC FM';
const MAX_QUOTES = 3;
const MAX_HIGHLIGHTS = 4;
/** Safety cap on the ledger; a 12 minute night produces a few hundred events. */
const MAX_LEDGER = 8000;

export interface RecapQuote {
  speaker: string;
  text: string;
  segment: SegmentKind;
  salience: number;
}

export interface RecapStats {
  gigsDone: number;
  cashEarned: number;
  topSpeedKmh: number;
  /** Longest single jump in seconds (0 when there was none worth a big_air event). */
  longestAirS: number;
  propsSmashed: number;
  chasesEscaped: number;
  busts: number;
}

export interface RecapData {
  title: string;
  /** The nickname the station gave the player. */
  alias: string;
  fameTier: number;
  fameTierName: string;
  famePoints: number;
  stats: RecapStats;
  /** The best aired lines of the night, highest salience first (at most 3). */
  quotes: RecapQuote[];
  /** The host's closing line, or null when the sign-off never aired. */
  signOff: { speaker: string; text: string } | null;
  /** The night's biggest moments phrased as short facts (also what the closing monologue is written from). */
  highlights: string[];
  /** Length of the night in sim seconds. */
  durationS: number;
}

export interface RecapInput {
  /** Every event of the session, in order (see NightLedger). */
  events: readonly GameEvent[];
  /** Every line that went on air, in order. */
  lines: readonly AiredLineView[];
  stats: Readonly<SimStats>;
  fame: Pick<FameSnapshot, 'points' | 'tier' | 'tierName'>;
  alias: string;
  /** The closing monologue's lines; the last one is shown as the sign-off. */
  signOff?: readonly { speaker: string; text: string }[] | null;
  durationS: number;
}

/** Collects every event of a session so the recap is not limited by the EventBus history window. */
export class NightLedger {
  readonly events: GameEvent[] = [];

  record(e: GameEvent): void {
    this.events.push(e);
    if (this.events.length > MAX_LEDGER) this.events.splice(0, this.events.length - MAX_LEDGER);
  }
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Dollars earned: every positive cash change (gig payouts and bonuses). */
export function cashEarned(events: readonly GameEvent[]): number {
  let total = 0;
  for (const e of events) if (e.type === 'cash_changed' && e.delta > 0) total += e.delta;
  return total;
}

/** Longest single jump of the night in seconds. */
export function longestAir(events: readonly GameEvent[]): number {
  let best = 0;
  for (const e of events) if (e.type === 'big_air') best = Math.max(best, e.airTime);
  return round1(best);
}

/**
 * The night's biggest moments as short facts, highest salience first, at most one per kind of moment.
 * Props and near misses are folded into one total each ("smashed 14 hydrants") so a long spree reads as one story.
 */
export function topMoments(events: readonly GameEvent[], alias: string, max = MAX_HIGHLIGHTS): string[] {
  const best = new Map<string, { salience: number; text: string }>();
  const offer = (key: string, salience: number, text: string): void => {
    const cur = best.get(key);
    if (!cur || salience > cur.salience) best.set(key, { salience, text });
  };
  const props = new Map<string, number>();
  let nearMisses = 0;
  let nearKmh = 0;
  for (const e of events) {
    if (e.type === 'prop_smashed') {
      const thing = e.prop.replace('_', ' ');
      props.set(thing, (props.get(thing) ?? 0) + 1);
      continue;
    }
    if (e.type === 'near_miss') {
      nearMisses++;
      nearKmh = Math.max(nearKmh, toKmh(e.speed));
      continue;
    }
    const beat = beatFromEvent(e);
    if (beat) offer(beat.data.kind, beat.salience, phrase(beat.data, alias));
  }
  let topThing = '';
  let topCount = 0;
  for (const [thing, n] of props) {
    if (n > topCount) {
      topThing = thing;
      topCount = n;
    }
  }
  if (topCount > 0) offer('props', propBurstSalience(topCount), phrase({ kind: 'props', thing: topThing, count: topCount }, alias));
  if (nearMisses >= 2) offer('near_miss', 2 + Math.min(3, Math.floor(nearMisses / 3)), phrase({ kind: 'near_miss', count: nearMisses, kmh: nearKmh }, alias));
  return [...best.values()]
    .sort((a, b) => b.salience - a.salience)
    .slice(0, max)
    .map((b) => b.text);
}

/**
 * The best aired lines: one line per segment (the first), highest salience first, earlier wins ties.
 * Intros, tier-up announcements and the sign-off are never quotes. Lines about the player come first; if the
 * night had none, any aired line will do so the card is never empty after a long night.
 */
export function bestQuotes(lines: readonly AiredLineView[], max = MAX_QUOTES): RecapQuote[] {
  const isCandidate = (l: AiredLineView): boolean => l.special !== 'recap' && l.special !== 'intro' && l.special !== 'fame_up';
  const bySegment = new Map<string, { line: AiredLineView; order: number }>();
  lines.forEach((l, i) => {
    if (!isCandidate(l)) return;
    const key = l.segmentId !== undefined ? `id:${l.segmentId}` : `${l.segment}:${l.salience ?? 0}:${Math.floor(l.at / 20)}`;
    if (!bySegment.has(key)) bySegment.set(key, { line: l, order: i });
  });
  const ranked = [...bySegment.values()].sort(
    (a, b) => Number(b.line.about ?? false) - Number(a.line.about ?? false) || (b.line.salience ?? 0) - (a.line.salience ?? 0) || a.order - b.order,
  );
  const seen = new Set<string>();
  const out: RecapQuote[] = [];
  for (const { line } of ranked) {
    if (seen.has(line.text)) continue;
    seen.add(line.text);
    out.push({ speaker: line.speaker, text: line.text, segment: line.segment, salience: line.salience ?? 0 });
    if (out.length === max) break;
  }
  return out.sort((a, b) => b.salience - a.salience);
}

/** Assemble the card data. Pure: the same input always gives the same card. */
export function buildRecap(input: RecapInput): RecapData {
  const { events, stats } = input;
  const sign = input.signOff && input.signOff.length > 0 ? input.signOff[input.signOff.length - 1]! : null;
  return {
    title: RECAP_TITLE,
    alias: input.alias,
    fameTier: input.fame.tier,
    fameTierName: input.fame.tierName,
    famePoints: input.fame.points,
    stats: {
      gigsDone: stats.gigsDone,
      cashEarned: cashEarned(events),
      topSpeedKmh: toKmh(stats.topSpeed),
      longestAirS: longestAir(events),
      propsSmashed: stats.propsSmashed,
      chasesEscaped: stats.chasesEscaped,
      busts: stats.busts,
    },
    quotes: bestQuotes(input.lines),
    signOff: sign ? { speaker: sign.speaker, text: sign.text } : null,
    highlights: topMoments(events, input.alias),
    durationS: input.durationS,
  };
}

/** The facts the closing monologue may use. */
export function toRecapFacts(data: RecapData): RecapFacts {
  return { ...data.stats, fameTier: data.fameTier, fameTierName: data.fameTierName, highlights: [...data.highlights] };
}

const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;

/** Short plain-text version for the clipboard. No long dashes anywhere (house style). */
export function recapText(data: RecapData): string {
  const s = data.stats;
  const out = [
    data.title,
    `${data.alias} - ${data.fameTierName} (fame tier ${data.fameTier})`,
    `Gigs ${s.gigsDone} | Earned ${money(s.cashEarned)} | Top speed ${s.topSpeedKmh} km/h | Longest air ${s.longestAirS.toFixed(1)} s`,
    `Props smashed ${s.propsSmashed} | Chases escaped ${s.chasesEscaped} | Busted ${s.busts}`,
  ];
  for (const q of data.quotes) out.push(`"${q.text}" - ${q.speaker}`);
  if (data.signOff) out.push(`${data.signOff.speaker}: "${data.signOff.text}"`);
  out.push('STATIC FM 88.8, the radio that is talking about you.');
  return out.join('\n');
}
