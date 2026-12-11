/**
 * Tiny slot grammar for the template tier.
 * Templates contain {slot} markers. {Slot} (capital first letter) capitalises the value.
 * A template is only ever used when every slot it needs has a value, so output never has holes.
 */
import type { Rng } from '../../core/rng';

export type SlotValue = string | number | undefined;
export type Slots = Record<string, SlotValue>;

const SLOT_RE = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

function upperFirst(s: string): string {
  return s.length ? s[0]!.toUpperCase() + s.slice(1) : s;
}

function lookup(name: string, slots: Slots): string | undefined {
  const capital = name[0] !== name[0]!.toLowerCase();
  const raw = slots[capital ? name[0]!.toLowerCase() + name.slice(1) : name];
  if (raw === undefined || raw === '') return undefined;
  const text = String(raw);
  return capital ? upperFirst(text) : text;
}

/** True when every slot in the template has a value. */
export function canFill(template: string, slots: Slots): boolean {
  for (const m of template.matchAll(SLOT_RE)) if (lookup(m[1]!, slots) === undefined) return false;
  return true;
}

/** Replace slots with values. Throws if one is missing (callers check canFill first). */
export function fill(template: string, slots: Slots): string {
  return template.replace(SLOT_RE, (_, name: string) => {
    const v = lookup(name, slots);
    if (v === undefined) throw new Error(`template slot "${name}" has no value`);
    return v;
  });
}

/** How many of the most recent rendered lines are avoided across every pool (a line shared by two pools, or a repeat in another key). */
export const RECENT_TEXT_WINDOW = 20;

/**
 * No-repeat chooser. Two layers:
 * 1. Per pool key, a template is never picked again while another fillable template in that pool has been
 *    used less recently (never-used first, then least recently used), so a pool cycles completely before
 *    anything comes back.
 * 2. Across all keys, a template whose rendered text is among the last RECENT_TEXT_WINDOW lines is skipped
 *    while any other fillable template would give a fresh line.
 */
export class Picker {
  private tick = 0;
  /** key -> template -> the tick it was last picked at. */
  private readonly lastUsed = new Map<string, Map<string, number>>();
  /** The last rendered lines, oldest first. */
  private recentText: string[] = [];

  /** Tell the picker about lines that aired from somewhere else (another tier), so they are avoided too. */
  noteAired(texts: readonly string[]): void {
    for (const t of texts) if (!this.recentText.includes(t)) this.remember(t);
  }

  private remember(text: string): void {
    this.recentText = [...this.recentText.filter((t) => t !== text), text].slice(-RECENT_TEXT_WINDOW);
  }

  /**
   * Pick a fillable template from the pool, or undefined when none can be filled.
   * `track: false` skips the cross-pool memory (for short names that are not "lines").
   */
  pick(key: string, pool: readonly string[], rng: Rng, slots: Slots, track = true): string | undefined {
    const fillable = pool.filter((t) => canFill(t, slots));
    if (fillable.length === 0) return undefined;
    let candidates = fillable;
    if (track) {
      const fresh = fillable.filter((t) => !this.recentText.includes(fill(t, slots)));
      if (fresh.length > 0) candidates = fresh;
    }
    const used = this.lastUsed.get(key) ?? new Map<string, number>();
    let oldest = Number.POSITIVE_INFINITY;
    let ties: string[] = [];
    for (const t of candidates) {
      const at = used.get(t) ?? -1;
      if (at < oldest) {
        oldest = at;
        ties = [t];
      } else if (at === oldest) ties.push(t);
    }
    const choice = rng.pick(ties);
    used.set(choice, ++this.tick);
    this.lastUsed.set(key, used);
    if (track) this.remember(fill(choice, slots));
    return choice;
  }

  /** Pick and fill in one step. */
  line(key: string, pool: readonly string[], rng: Rng, slots: Slots): string | undefined {
    const t = this.pick(key, pool, rng, slots);
    return t === undefined ? undefined : fill(t, slots);
  }
}

const ORDINALS = ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];

/** 3 -> "third", 15 -> "15th". */
export function ordinal(n: number): string {
  if (n >= 0 && n < ORDINALS.length) return ORDINALS[n]!;
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

/** "hydrant" + 4 -> "hydrants"; handles the few irregulars our prop names have. */
export function plural(noun: string, count: number): string {
  return count === 1 ? noun : `${noun}s`;
}

/** 1200 -> "$1,200". */
export function money(n: number): string {
  return `$${Math.round(n).toLocaleString('en-US')}`;
}
