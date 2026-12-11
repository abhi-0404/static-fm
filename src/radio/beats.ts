/** Pure helpers that turn game events into "beats": short, factual, scored story moments for the radio. */
import { ordinal } from '../ai/templates/grammar';
import type { BeatData, BeatKind } from '../ai/types';
import type { GameEvent } from '../core/events';

export interface Beat {
  id: number;
  kind: BeatKind;
  /** 0-10: how badly the station wants to talk about this right now. */
  salience: number;
  /** Sim time of the latest event folded into this beat. */
  t: number;
  data: BeatData;
  /** True once a segment was requested with this beat (it then becomes a callback). */
  used: boolean;
}

/** Beats at or above this salience interrupt the music within about a second. */
export const HIGH_SALIENCE = 7;

/** Static salience per kind; bursts and speed add to it (see director). */
export const BASE_SALIENCE: Record<BeatKind, number> = {
  busted: 10,
  escaped: 9,
  gig_done: 8,
  big_air: 7,
  crash_cop: 7,
  /** Paying the Spritz & Shine garage to vanish from the cops. */
  respray: 7,
  gig_failed: 6,
  car_stolen: 5,
  heat_up: 5,
  crash_building: 4,
  crash_car: 4,
  gig_started: 4,
  crash_wall: 3,
  props: 3,
  landmark: 3,
  speeding: 2,
  near_miss: 2,
  district: 2,
  idle: 0,
  /** The session opener: aired by the station itself on start, not scored from an event. */
  intro: 0,
  /** Tier-ups and the closing monologue are requested by the station itself, not scored from an event. */
  fame_up: 8,
  recap: 9,
};

const KMH = 3.6;
export const toKmh = (metresPerSecond: number): number => Math.round(metresPerSecond * KMH);

function hueName(h: number): string {
  if (h < 15 || h >= 345) return 'red';
  if (h < 45) return 'orange';
  if (h < 70) return 'yellow';
  if (h < 160) return 'green';
  if (h < 200) return 'teal';
  if (h < 260) return 'blue';
  if (h < 300) return 'purple';
  return 'pink';
}

/** "#2a9d8f" -> "teal". Non-hex input is returned as is, so tests and models can pass plain names. */
export function colorName(color: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return color.toLowerCase();
  const n = parseInt(m[1]!, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (l < 0.16) return 'black';
  if (l > 0.88) return 'white';
  if (d < 0.12) return 'grey';
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const name = hueName(h * 60);
  return name === 'orange' && l < 0.38 ? 'brown' : name;
}

/** Last word of a model name: "Vesta Comet" -> "Comet". */
const modelNickname = (model: string): string => model.trim().split(/\s+/).pop() ?? model;

/** The running nickname, fixed for the session: "the Teal Comet guy". */
export function aliasFromCar(model: string, color: string): string {
  const c = colorName(color);
  return `the ${c[0]!.toUpperCase()}${c.slice(1)} ${modelNickname(model)} guy`;
}

export const DEFAULT_ALIAS = 'the Mystery Motorist';

/** In-game clock for "it is 11:45 PM" fillers: starts at 10:30 PM, a real minute is 15 game minutes. */
export function clockString(simSeconds: number): string {
  const total = Math.floor(22 * 60 + 30 + simSeconds / 4) % (24 * 60);
  const h24 = Math.floor(total / 60);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(total % 60).padStart(2, '0')} ${h24 < 12 ? 'AM' : 'PM'}`;
}

/** Plain-English sentence for a beat, always starting with the alias. The LLM tiers see exactly this text. */
export function phrase(d: BeatData, alias: string): string {
  const on = d.street ? ` on ${d.street}` : '';
  switch (d.kind) {
    case 'busted':
      return `${alias} got busted${on}${d.seconds ? ` after a ${Math.round(d.seconds)} second chase` : ''}`;
    case 'escaped':
      return `${alias} shook the cops${on}${d.seconds ? ` after a ${Math.round(d.seconds)} second chase` : ''}`;
    case 'crash_cop':
      return `${alias} slammed into a police car${on} at ${d.kmh} km/h`;
    case 'crash_car':
      return `${alias} hit another car${on} at ${d.kmh} km/h`;
    case 'crash_building':
      return `${alias} drove into a building${on} at ${d.kmh} km/h`;
    case 'crash_wall':
      return `${alias} hit a wall${on} at ${d.kmh} km/h`;
    case 'big_air':
      return `${alias} caught ${d.seconds} seconds of air${on}`;
    case 'props': {
      const n = d.count ?? 1;
      const what = n === 1 ? `a ${d.thing}` : `${n} ${d.thing}s`;
      const tally = d.nth && d.nth >= 2 ? ` (the ${ordinal(d.nth)} ${d.thing} there tonight)` : '';
      return `${alias} smashed ${what}${on}${tally}`;
    }
    case 'near_miss':
      return `${alias} had ${d.count ?? 1} near ${(d.count ?? 1) === 1 ? 'miss' : 'misses'}${on}, up to ${d.kmh} km/h`;
    case 'speeding':
      return `${alias} hit ${d.kmh} km/h${on}`;
    case 'car_stolen':
      return `${alias} took a ${d.color} ${d.model}${on}`;
    case 'landmark':
      return `${alias} pulled up at ${d.place}`;
    case 'district':
      return `${alias} drove into ${d.district}`;
    case 'gig_done':
      return `${alias} finished the gig "${d.title}" and earned $${d.amount}`;
    case 'gig_failed':
      return `${alias} failed the gig "${d.title}"`;
    case 'gig_started':
      return `${alias} took the gig "${d.title}"`;
    case 'heat_up':
      return `${alias} reached ${d.heat} stars of police heat${on}`;
    case 'idle':
      return `${alias} is cruising ${d.street ?? 'around town'}`;
    case 'intro':
      return `${alias} has just arrived in Port Halcyon and stepped out by the STATIC FM tower`;
    case 'respray':
      return `${alias} paid $${d.amount} at the Spritz & Shine Respray garage${on} and drove out ${d.color}, with the heat gone`;
    case 'fame_up':
      return `${alias} just rose to fame tier ${d.count} on STATIC FM: "${d.title}"`;
    case 'recap':
      return `${alias}'s night on STATIC FM is over and the host is signing off`;
  }
}

/** The beat a single game event produces, or undefined if the radio does not care. */
export function beatFromEvent(e: GameEvent): { data: BeatData; salience: number } | undefined {
  switch (e.type) {
    case 'crash': {
      if (e.target === 'cop') return pack({ kind: 'crash_cop', street: e.street, district: e.district, kmh: toKmh(e.speed) });
      if (e.speed < 5) return undefined;
      const kind: BeatKind = e.target === 'building' ? 'crash_building' : e.target === 'wall' ? 'crash_wall' : 'crash_car';
      return pack({ kind, street: e.street, district: e.district, kmh: toKmh(e.speed) }, e.speed > 18 ? 1 : 0);
    }
    case 'big_air':
      return e.airTime < 1 ? undefined : pack({ kind: 'big_air', street: e.street, seconds: Math.round(e.airTime * 10) / 10 }, e.airTime >= 2.5 ? 1 : 0);
    case 'car_taken':
      return e.stolen ? pack({ kind: 'car_stolen', street: e.street, model: e.model, color: colorName(e.color) }) : undefined;
    case 'heat_changed':
      return e.to > e.from && e.to >= 3 ? pack({ kind: 'heat_up', heat: Math.ceil(e.to) }) : undefined;
    case 'chase_ended':
      return pack({ kind: e.outcome === 'busted' ? 'busted' : 'escaped', street: e.street, seconds: Math.round(e.duration) });
    case 'landmark_visited':
      return pack({ kind: 'landmark', place: e.landmarkName });
    case 'district_entered':
      return pack({ kind: 'district', district: e.district });
    case 'gig_started':
      return pack({ kind: 'gig_started', title: e.title });
    case 'gig_completed':
      return pack({ kind: 'gig_done', title: e.title, amount: e.payout + e.bonus });
    case 'gig_failed':
      return pack({ kind: 'gig_failed', title: e.title });
    case 'respray':
      return pack({ kind: 'respray', street: e.street, color: colorName(e.color), amount: e.cost });
    default:
      return undefined;
  }
}

function pack(data: BeatData, bonus = 0): { data: BeatData; salience: number } {
  return { data, salience: BASE_SALIENCE[data.kind] + bonus };
}

/** Salience of a prop-smash burst: 3 for one prop, then 3 + count, so four props in 10 s interrupts the music. */
export function propBurstSalience(count: number): number {
  return count <= 1 ? BASE_SALIENCE.props : Math.min(9, BASE_SALIENCE.props + count);
}

/** Salience of a near-miss streak. */
export function nearMissSalience(count: number): number {
  return Math.min(6, BASE_SALIENCE.near_miss + Math.floor(count / 3));
}
