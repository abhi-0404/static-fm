/** Structured NPC memory: short facts about the player, filled from game events and from conversations. */
import type { BeatKind, NpcMemoryFact } from '../ai/types';
import type { GameEvent } from '../core/events';
import { beatFromEvent, phrase } from '../radio/beats';

/** Which beat kinds each character cares about enough to remember. */
const INTERESTS: Record<string, readonly BeatKind[]> = {
  saffron: ['gig_done', 'gig_failed', 'gig_started', 'car_stolen'],
  jinx: ['big_air', 'speeding', 'car_stolen', 'crash_car', 'near_miss'],
  barnaby: ['busted', 'escaped', 'crash_cop', 'heat_up'],
  pip: ['props', 'big_air', 'busted', 'escaped', 'gig_done', 'car_stolen'],
};

const MAX_FACTS = 12;
const BURST_WINDOW_S = 10;

/** The player-facing sentence for an event ("you smashed 3 hydrants on Gullwing Ave"), if any character would care. */
export function memoryLine(npcId: string, e: GameEvent): string | undefined {
  const beat = beatFromEvent(e);
  if (!beat || !INTERESTS[npcId]?.includes(beat.data.kind)) return undefined;
  return phrase(beat.data, 'you');
}

/** Memory of one NPC. Folds prop-smash bursts into one fact so the list stays readable. */
export class NpcMemory {
  private facts: NpcMemoryFact[] = [];
  private burst: { key: string; count: number; t: number } | undefined;

  all(): NpcMemoryFact[] {
    return this.facts.map((f) => ({ ...f }));
  }

  add(t: number, text: string): void {
    this.burst = undefined;
    this.push({ t, text });
  }

  /** Record a smashed prop; consecutive smashes of the same thing on the same street become one fact. */
  addProp(t: number, thing: string, street: string): void {
    const key = `${thing}|${street}`;
    const last = this.facts[this.facts.length - 1];
    if (this.burst && last && this.burst.key === key && t - this.burst.t <= BURST_WINDOW_S) {
      this.burst.count++;
      this.burst.t = t;
      last.t = t;
      last.text = propText(thing, street, this.burst.count);
      return;
    }
    this.burst = { key, count: 1, t };
    this.push({ t, text: propText(thing, street, 1) });
  }

  private push(fact: NpcMemoryFact): void {
    this.facts.push(fact);
    if (this.facts.length > MAX_FACTS) this.facts.shift();
  }
}

function propText(thing: string, street: string, count: number): string {
  return `you smashed ${count === 1 ? `a ${thing}` : `${count} ${thing}s`} on ${street}`;
}
