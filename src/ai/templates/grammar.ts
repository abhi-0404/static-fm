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

/**
 * No-repeat chooser. Each pool key remembers its recent picks and avoids them while other fillable
 * options exist, so a long session cycles through the whole pool before any line comes back.
 */
export class Picker {
  private recent = new Map<string, string[]>();

  /** Pick a fillable template from the pool, or undefined when none can be filled. */
  pick(key: string, pool: readonly string[], rng: Rng, slots: Slots): string | undefined {
    const fillable = pool.filter((t) => canFill(t, slots));
    if (fillable.length === 0) return undefined;
    const seen = this.recent.get(key) ?? [];
    const fresh = fillable.filter((t) => !seen.includes(t));
    const choice = rng.pick(fresh.length > 0 ? fresh : fillable);
    const window = Math.max(1, Math.floor(pool.length * 0.75));
    this.recent.set(key, [...seen.filter((t) => t !== choice), choice].slice(-window));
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
