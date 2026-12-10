/**
 * Durable Object (SQLite storage) holding the spend counters. One global instance, so counts are exact:
 * a Durable Object processes requests one at a time, so read-decide-increment cannot race.
 *
 * POST /consume  {session, ip}  ->  {ok:true} | {ok:false, error}
 * POST /spent                   ->  marks today as spent (Workers AI itself ran out)
 */
import { decide, parseLimits, utcDay, type Counters, type Limits } from './budget';
import type { DurableObjectState, Env, SqlStorage } from './env';

const DAY_MS = 86_400_000;
const SWEEP_EVERY = 200;

export class BudgetCounter {
  private readonly sql: SqlStorage;
  private readonly limits: Limits;
  private calls = 0;

  constructor(state: DurableObjectState, env: Env) {
    this.sql = state.storage.sql;
    this.limits = parseLimits(env);
    this.sql.exec('CREATE TABLE IF NOT EXISTS counters (key TEXT PRIMARY KEY, n INTEGER NOT NULL, expires INTEGER NOT NULL)');
  }

  async fetch(request: Request): Promise<Response> {
    const now = Date.now();
    const day = utcDay(now);
    const url = new URL(request.url);
    if (url.pathname === '/spent') {
      this.bump(`x:${day}`, now + DAY_MS);
      return Response.json({ ok: true });
    }
    const { session, ip } = (await request.json()) as { session: string; ip: string };
    const keys = {
      global: `g:${day}`,
      session: `s:${day}:${session}`,
      minute: `m:${Math.floor(now / 60_000)}:${session}`,
      ip: `i:${day}:${ip}`,
    };
    const counters: Counters = {
      spent: this.read(`x:${day}`) > 0,
      global: this.read(keys.global),
      sessionMinute: this.read(keys.minute),
      sessionDay: this.read(keys.session),
      ipDay: this.read(keys.ip),
    };
    const decision = decide(counters, this.limits);
    if (decision.ok) {
      this.bump(keys.global, now + DAY_MS);
      this.bump(keys.session, now + DAY_MS);
      this.bump(keys.minute, now + 120_000);
      this.bump(keys.ip, now + DAY_MS);
      if (++this.calls % SWEEP_EVERY === 0) this.sql.exec('DELETE FROM counters WHERE expires < ?', now);
    }
    return Response.json(decision);
  }

  private read(key: string): number {
    const row = this.sql.exec('SELECT n FROM counters WHERE key = ?', key).toArray()[0];
    return row ? Number(row.n) : 0;
  }

  private bump(key: string, expires: number): void {
    this.sql.exec(
      'INSERT INTO counters (key, n, expires) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET n = n + 1, expires = excluded.expires',
      key,
      expires,
    );
  }
}
