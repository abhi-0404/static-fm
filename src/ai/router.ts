/**
 * AIRouter: one entry point for radio, gigs and NPC chat.
 * Tries remote, then browser, then template. Every answer is schema-validated; anything invalid or slow
 * moves to the next tier. It never throws: the template tier is the floor, and a hardcoded answer is the floor below that.
 */
import { hashString } from '../core/rng';
import type { GigSpec } from '../sim/types';
import { BrowserProvider } from './browser';
import { Lru } from './lru';
import { BudgetSpentError, RemoteProvider } from './remote';
import { safeGig, safeNpc, safeRadio } from './safe';
import { TemplateProvider } from './templates';
import {
  type AIProvider,
  type AIStats,
  type GigRequest,
  type NpcReply,
  type NpcRequest,
  type RadioRequest,
  type RadioSegment,
  type TierId,
} from './types';
import { validateGig, validateNpc, validateRadio, type Checked } from './validate';

export interface AIRouterOptions {
  /** Base URL of the AI proxy. Defaults to VITE_AI_URL when set. */
  remoteUrl?: string;
  /** Per-provider-call timeout, default 3500 ms. */
  timeoutMs?: number;
  /** Custom provider list in priority order (tests). A template provider is appended if missing. */
  providers?: AIProvider[];
}

const DEFAULT_TIMEOUT_MS = 3500;

function envRemoteUrl(): string | undefined {
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env;
    return env?.VITE_AI_URL || undefined;
  } catch {
    return undefined;
  }
}

class TimeoutError extends Error {
  constructor(ms: number) {
    super(`timed out after ${ms} ms`);
    this.name = 'TimeoutError';
  }
}

export class AIRouter {
  readonly stats: AIStats = {
    calls: { remote: 0, browser: 0, template: 0 },
    failures: { remote: 0, browser: 0, template: 0 },
    lastTier: null,
    lastLatencyMs: 0,
    lastError: null,
    budgetSpent: false,
  };
  private readonly providers: AIProvider[];
  private readonly disabled = new Set<TierId>();
  private readonly timeoutMs: number;
  private readonly cache = new Lru<unknown>(64);
  private gigCounter = 0;

  constructor(opts: AIRouterOptions = {}) {
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const providers = opts.providers ? [...opts.providers] : this.defaultProviders(opts.remoteUrl ?? envRemoteUrl());
    if (!providers.some((p) => p.tier === 'template')) providers.push(new TemplateProvider());
    this.providers = providers;
  }

  /** Turn a tier on or off (the settings menu and the debug overlay use this). Template cannot be disabled. */
  setTierEnabled(tier: TierId, on: boolean): void {
    if (tier === 'template') return;
    if (on) this.disabled.delete(tier);
    else this.disabled.add(tier);
  }

  radio(req: RadioRequest): Promise<RadioSegment> {
    return this.run({
      op: 'radio',
      req,
      cacheable: true,
      call: (p, signal) => p.radio(req, signal),
      check: (raw, tier) => validateRadio(raw, req, tier),
      safe: () => safeRadio(req),
    });
  }

  gig(req: GigRequest): Promise<GigSpec> {
    return this.run<GigSpec>({
      op: 'gig',
      req,
      cacheable: false,
      call: (p, signal) => p.gig(req, signal),
      check: (raw, tier) => validateGig(raw, req, tier, this.uniqueGigId(tier)),
      safe: () => ({ ...safeGig(req), id: this.uniqueGigId('template') }),
    });
  }

  npc(req: NpcRequest): Promise<NpcReply> {
    return this.run({
      op: 'npc',
      req,
      cacheable: true,
      call: (p, signal) => p.npc(req, signal),
      check: (raw, tier) => validateNpc(raw, tier),
      safe: () => safeNpc(),
    });
  }

  private defaultProviders(remoteUrl: string | undefined): AIProvider[] {
    const list: AIProvider[] = [];
    if (remoteUrl) list.push(new RemoteProvider({ baseUrl: remoteUrl }));
    list.push(new BrowserProvider(), new TemplateProvider());
    return list;
  }

  private uniqueGigId(tier: TierId): string {
    return `${tier.slice(0, 1)}${Date.now().toString(36).slice(-5)}-${++this.gigCounter}`;
  }

  private async run<T extends { source: string }>(job: {
    op: string;
    req: unknown;
    cacheable: boolean;
    call: (p: AIProvider, signal: AbortSignal) => Promise<unknown>;
    check: (raw: unknown, tier: TierId) => Checked<T>;
    safe: () => T;
  }): Promise<T> {
    const key = `${job.op}:${hashString(JSON.stringify(job.req))}`;
    if (job.cacheable) {
      const hit = this.cache.get(key) as T | undefined;
      if (hit) return structuredClone(hit);
    }
    for (const provider of this.providers) {
      if (this.disabled.has(provider.tier) || !this.isAvailable(provider)) continue;
      const started = Date.now();
      this.stats.calls[provider.tier]++;
      try {
        const raw = await this.withTimeout(provider, job.call);
        const checked = job.check(raw, provider.tier);
        if (!checked.ok) throw new Error(checked.reason);
        this.stats.lastTier = provider.tier;
        this.stats.lastLatencyMs = Date.now() - started;
        this.stats.lastError = null;
        if (job.cacheable && provider.tier !== 'template') this.cache.set(key, structuredClone(checked.value));
        return checked.value;
      } catch (err) {
        this.noteFailure(provider.tier, err);
      }
    }
    this.stats.lastTier = 'template';
    return job.safe();
  }

  private isAvailable(p: AIProvider): boolean {
    try {
      return p.available();
    } catch {
      return false;
    }
  }

  private noteFailure(tier: TierId, err: unknown): void {
    this.stats.failures[tier]++;
    this.stats.lastError = err instanceof Error ? err.message : String(err);
    if (err instanceof BudgetSpentError) this.stats.budgetSpent = true;
  }

  private async withTimeout(provider: AIProvider, call: (p: AIProvider, s: AbortSignal) => Promise<unknown>): Promise<unknown> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new TimeoutError(this.timeoutMs));
      }, this.timeoutMs);
    });
    try {
      return await Promise.race([call(provider, controller.signal), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}
