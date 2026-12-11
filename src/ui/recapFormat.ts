/** Shared formatting for the recap card (DOM) and the PNG (canvas), so both show the same numbers. */
import type { RecapData } from '../game/recap';

export interface StatTile {
  label: string;
  value: string;
  accent?: 'good' | 'bad';
}

const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;

/** Shorten text to `max` characters at a word boundary, with an ellipsis. */
export function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 3);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[ ,;:.!?]+$/, '')}...`;
}

/** The eight stat tiles of the card, in reading order. */
export function formatStats(data: RecapData): StatTile[] {
  const s = data.stats;
  return [
    { label: 'GIGS DONE', value: String(s.gigsDone) },
    { label: 'CASH EARNED', value: money(s.cashEarned), accent: 'good' },
    { label: 'TOP SPEED', value: `${s.topSpeedKmh} KM/H` },
    { label: 'LONGEST AIR', value: `${s.longestAirS.toFixed(1)} S` },
    { label: 'PROPS SMASHED', value: String(s.propsSmashed) },
    { label: 'FAME POINTS', value: String(data.famePoints) },
    { label: 'CHASES ESCAPED', value: String(s.chasesEscaped), accent: 'good' },
    { label: 'TIMES BUSTED', value: String(s.busts), accent: s.busts > 0 ? 'bad' : undefined },
  ];
}
