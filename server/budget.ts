/** Spend-cap decisions. Pure functions; the Durable Object (budgetCounter.ts) supplies the counters. */
import type { Env } from './env';

export interface Limits {
  /** Global model calls per UTC day. */
  dailyCap: number;
  sessionPerMinute: number;
  sessionPerDay: number;
  ipPerDay: number;
}

export interface Counters {
  /** Today's global spent flag (set when Workers AI itself reported 3036). */
  spent: boolean;
  global: number;
  sessionMinute: number;
  sessionDay: number;
  ipDay: number;
}

export type Decision = { ok: true } | { ok: false; error: 'budget_spent' | 'rate_limited' };

const int = (v: string | undefined, fallback: number): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};

/** Limits from env vars: DAILY_CALL_CAP (3000), SESSION_PER_MINUTE (20), SESSION_PER_DAY (120), IP_PER_DAY (400). */
export function parseLimits(env: Pick<Env, 'DAILY_CALL_CAP' | 'SESSION_PER_MINUTE' | 'SESSION_PER_DAY' | 'IP_PER_DAY'>): Limits {
  return {
    dailyCap: int(env.DAILY_CALL_CAP, 3000),
    sessionPerMinute: int(env.SESSION_PER_MINUTE, 20),
    sessionPerDay: int(env.SESSION_PER_DAY, 120),
    ipPerDay: int(env.IP_PER_DAY, 400),
  };
}

/** Allow or refuse one more model call given today's counters. Global exhaustion wins over per-user limits. */
export function decide(c: Counters, limits: Limits): Decision {
  if (c.spent || c.global >= limits.dailyCap) return { ok: false, error: 'budget_spent' };
  if (c.sessionMinute >= limits.sessionPerMinute || c.sessionDay >= limits.sessionPerDay || c.ipDay >= limits.ipPerDay) {
    return { ok: false, error: 'rate_limited' };
  }
  return { ok: true };
}

/** "2026-12-11" for a timestamp, in UTC (Workers AI quotas reset at 00:00 UTC). */
export function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}
