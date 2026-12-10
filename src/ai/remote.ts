/** Tier A: our own server proxy (Cloudflare Worker or the local mock). Never talks to a model vendor directly. */
import type { AIProvider, GigRequest, NpcRequest, RadioRequest, TierId } from './types';

/** Thrown when the server says today's AI budget is gone; the router switches to templates. */
export class BudgetSpentError extends Error {
  constructor() {
    super('budget_spent');
    this.name = 'BudgetSpentError';
  }
}

const STORAGE_KEY = 'staticfm.ai.budgetSpentUntil';
const SESSION_KEY = 'staticfm.ai.session';
const FAILURES_BEFORE_COOLDOWN = 3;
const COOLDOWN_MS = 30_000;

export interface RemoteOptions {
  baseUrl: string;
  /** Injectable for tests. */
  fetchImpl?: typeof fetch;
  /** Injectable clock for tests. */
  now?: () => number;
}

/** Start of the next UTC day, when Workers AI quotas reset. */
export function nextUtcMidnight(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function newSessionId(): string {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export class RemoteProvider implements AIProvider {
  readonly tier: TierId = 'remote';
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly sessionId: string;
  private spentUntil = 0;
  private coolUntil = 0;
  private failures = 0;

  constructor(opts: RemoteOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.fetchImpl = opts.fetchImpl ?? ((...a) => fetch(...a));
    this.now = opts.now ?? Date.now;
    this.sessionId = this.loadSessionId();
    const saved = Number(storage()?.getItem(STORAGE_KEY) ?? 0);
    if (Number.isFinite(saved)) this.spentUntil = saved;
  }

  available(): boolean {
    const t = this.now();
    return t >= this.spentUntil && t >= this.coolUntil;
  }

  radio(req: RadioRequest, signal: AbortSignal): Promise<unknown> {
    return this.post('radio', req, signal);
  }

  gig(req: GigRequest, signal: AbortSignal): Promise<unknown> {
    return this.post('gig', req, signal);
  }

  npc(req: NpcRequest, signal: AbortSignal): Promise<unknown> {
    return this.post('npc', req, signal);
  }

  private loadSessionId(): string {
    try {
      const store = typeof sessionStorage === 'undefined' ? undefined : sessionStorage;
      const existing = store?.getItem(SESSION_KEY);
      if (existing) return existing;
      const id = newSessionId();
      store?.setItem(SESSION_KEY, id);
      return id;
    } catch {
      return newSessionId();
    }
  }

  private async post(route: 'radio' | 'gig' | 'npc', body: unknown, signal: AbortSignal): Promise<unknown> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}/api/${route}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-session-id': this.sessionId },
        body: JSON.stringify(body),
        signal,
      });
    } catch (err) {
      this.noteFailure();
      throw err;
    }
    if (res.status === 429 && (await this.isBudgetSpent(res))) {
      this.spentUntil = nextUtcMidnight(this.now());
      storage()?.setItem(STORAGE_KEY, String(this.spentUntil));
      throw new BudgetSpentError();
    }
    if (!res.ok) {
      this.noteFailure();
      throw new Error(`remote ${route} failed: HTTP ${res.status}`);
    }
    this.failures = 0;
    return res.json();
  }

  private async isBudgetSpent(res: Response): Promise<boolean> {
    try {
      const data = (await res.clone().json()) as { error?: unknown };
      return data.error === 'budget_spent';
    } catch {
      return false;
    }
  }

  /** Three failures in a row pause this tier for 30 s so a dead server does not eat every timeout. */
  private noteFailure(): void {
    if (++this.failures >= FAILURES_BEFORE_COOLDOWN) {
      this.coolUntil = this.now() + COOLDOWN_MS;
      this.failures = 0;
    }
  }
}
