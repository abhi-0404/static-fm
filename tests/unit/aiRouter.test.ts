import { describe, expect, it, vi } from 'vitest';
import { AIRouter } from '../../src/ai/router';
import { BudgetSpentError, RemoteProvider, nextUtcMidnight } from '../../src/ai/remote';
import { WebLlmProvider } from '../../src/ai/browser';
import { TemplateProvider } from '../../src/ai/templates';
import { GigSpecSchema, NpcReplySchema, RadioSegmentSchema } from '../../src/ai/types';
import { facts, fakeProvider, gigReq, gigWorld, npcReq, radioReq } from './aiFakes';

const goodSegment = { kind: 'dj', lines: [{ speaker: 'Dusty Velour', voice: 'host', text: 'Remote says hello, Port Halcyon.' }] };
const goodGig = (at = 'burger_shack', over: object = {}) => ({
  id: 'same-id',
  type: 'delivery',
  title: 'Remote Run',
  giver: 'Saffron Delgado',
  brief: 'Take the thing from here to there, quickly.',
  steps: [{ label: 'Go there', at, timeLimit: 60 }],
  payout: 300,
  rules: {},
  ...over,
});
const goodNpc = { text: 'Remote reply, sugar.', mood: 'friendly', action: 'none' };

const router = (...providers: ReturnType<typeof fakeProvider>[]) => new AIRouter({ providers, timeoutMs: 80 });

describe('AIRouter radio fallback', () => {
  it('uses the remote answer when it is valid', async () => {
    const r = router(fakeProvider('remote', { radio: async () => goodSegment }));
    const seg = await r.radio(radioReq());
    expect(seg.source).toBe('remote');
    expect(seg.lines[0]!.text).toContain('Remote says hello');
    expect(r.stats.lastTier).toBe('remote');
  });

  it.each([
    ['throws', () => Promise.reject(new Error('boom'))],
    ['times out', () => new Promise(() => undefined)],
    ['returns malformed JSON', async () => ({ nope: true })],
    ['returns the wrong kind', async () => ({ ...goodSegment, kind: 'news' })],
    ['returns blocked content', async () => ({ kind: 'dj', lines: [{ speaker: 'x', voice: 'host', text: 'this is a grand theft auto joke' }] })],
    ['returns an empty string', async () => ''],
    ['is rate limited', () => Promise.reject(new Error('remote radio failed: HTTP 429'))],
  ])('falls back to a valid template answer when remote %s', async (_name, radio) => {
    const r = router(fakeProvider('remote', { radio }));
    const seg = await r.radio(radioReq());
    expect(RadioSegmentSchema.safeParse(seg).success).toBe(true);
    expect(seg.source).toBe('template');
    expect(r.stats.failures.remote).toBe(1);
    expect(r.stats.calls.template).toBe(1);
    expect(r.stats.lastError).toBeNull();
  });

  it('records the error and flags budgetSpent when the server says budget_spent', async () => {
    const r = router(fakeProvider('remote', { radio: () => Promise.reject(new BudgetSpentError()) }));
    const seg = await r.radio(radioReq());
    expect(seg.source).toBe('template');
    expect(r.stats.budgetSpent).toBe(true);
  });

  it('replaces long dashes from a model with hyphens (house style)', async () => {
    const dashed = { kind: 'dj', lines: [{ speaker: 'Dusty Velour', voice: 'host', text: 'Quiet night \u2014 too quiet \u2013 right?' }] };
    const seg = await router(fakeProvider('remote', { radio: async () => dashed })).radio(radioReq());
    expect(seg.source).toBe('remote');
    expect(seg.lines[0]!.text).not.toMatch(/[\u2013\u2014]/);
  });

  it('skips unavailable and disabled tiers without calling them', async () => {
    const radio = vi.fn(async () => goodSegment);
    const r = router(fakeProvider('remote', { radio, available: () => false }));
    expect((await r.radio(radioReq())).source).toBe('template');
    const r2 = router(fakeProvider('remote', { radio }));
    r2.setTierEnabled('remote', false);
    expect((await r2.radio(radioReq())).source).toBe('template');
    expect(radio).not.toHaveBeenCalled();
    r2.setTierEnabled('remote', true);
    expect((await r2.radio(radioReq())).source).toBe('remote');
  });

  it('tries remote, then browser, then template in order', async () => {
    const order: string[] = [];
    const r = router(
      fakeProvider('remote', { radio: async () => (order.push('remote'), { bad: 1 }) }),
      fakeProvider('browser', { radio: async () => (order.push('browser'), goodSegment) }),
    );
    expect((await r.radio(radioReq())).source).toBe('browser');
    expect(order).toEqual(['remote', 'browser']);
  });

  it('caches remote answers for an identical request', async () => {
    const radio = vi.fn(async () => goodSegment);
    const r = router(fakeProvider('remote', { radio }));
    await r.radio(radioReq());
    await r.radio(radioReq());
    expect(radio).toHaveBeenCalledTimes(1);
    await r.radio(radioReq({ seed: 99 }));
    expect(radio).toHaveBeenCalledTimes(2);
  });

  it('never throws, even if the template provider itself throws', async () => {
    const broken = fakeProvider('template');
    const r = new AIRouter({ providers: [broken] });
    const seg = await r.radio(radioReq({ kind: 'news' }));
    expect(RadioSegmentSchema.safeParse(seg).success).toBe(true);
    expect(seg.kind).toBe('news');
    expect(NpcReplySchema.safeParse(await r.npc(npcReq())).success).toBe(true);
    const gig = await r.gig(gigReq());
    expect(GigSpecSchema.safeParse(gig).success).toBe(true);
  });

  it('keeps default providers working with no options (template only, no network)', async () => {
    const r = new AIRouter();
    expect((await r.radio(radioReq())).source).toBe('template');
    expect(new WebLlmProvider().available()).toBe(false);
    expect(new TemplateProvider().available()).toBe(true);
  });
});

describe('AIRouter timeouts and cache keys', () => {
  it('gives the remote tier 4.5 s by default (the Worker spends at most about 3 s) and others 3.5 s', async () => {
    vi.useFakeTimers();
    try {
      const slow = (ms: number) => () => new Promise<unknown>((resolve) => setTimeout(() => resolve(goodSegment), ms));
      const r = new AIRouter({ providers: [fakeProvider('remote', { radio: slow(4300) })] });
      const pending = r.radio(radioReq());
      await vi.advanceTimersByTimeAsync(4400);
      expect((await pending).source).toBe('remote');
      const r2 = new AIRouter({ providers: [fakeProvider('remote', { radio: slow(4800) })] });
      const late = r2.radio(radioReq());
      await vi.advanceTimersByTimeAsync(4600);
      expect((await late).source).toBe('template');
      const r3 = new AIRouter({ providers: [fakeProvider('browser', { radio: slow(3700) })] });
      const browserLate = r3.radio(radioReq());
      await vi.advanceTimersByTimeAsync(3600);
      expect((await browserLate).source).toBe('template');
    } finally {
      vi.useRealTimers();
    }
  });

  it('honours tierTimeoutMs overrides and a per-call maxMs cap', async () => {
    vi.useFakeTimers();
    try {
      const slow = () => new Promise<unknown>((resolve) => setTimeout(() => resolve(goodSegment), 1000));
      const tight = new AIRouter({ providers: [fakeProvider('remote', { radio: slow })], tierTimeoutMs: { remote: 200 } });
      const a = tight.radio(radioReq());
      await vi.advanceTimersByTimeAsync(250);
      expect((await a).source).toBe('template');
      const capped = new AIRouter({ providers: [fakeProvider('remote', { radio: slow })] });
      const b = capped.radio(radioReq(), { maxMs: 300 });
      await vi.advanceTimersByTimeAsync(350);
      expect((await b).source).toBe('template');
    } finally {
      vi.useRealTimers();
    }
  });

  it('caches radio by kind + beats + callbacks, ignoring the seed and recentLines', async () => {
    const radio = vi.fn(async () => goodSegment);
    const r = router(fakeProvider('remote', { radio }));
    const base = { beats: ['the Teal Comet guy hit a wall on Gullwing Ave'], callbacks: ['earlier, a hydrant fell'] };
    await r.radio(radioReq({ seed: 1, facts: facts({ ...base, recentLines: ['a'] }) }));
    await r.radio(radioReq({ seed: 2, facts: facts({ ...base, recentLines: ['b', 'c'] }) }));
    expect(radio).toHaveBeenCalledTimes(1);
    await r.radio(radioReq({ seed: 1, facts: facts({ ...base, beats: ['something else happened'] }) }));
    expect(radio).toHaveBeenCalledTimes(2);
    await r.radio(radioReq({ seed: 1, kind: 'dj', facts: facts({ ...base, callbacks: [] }) }));
    expect(radio).toHaveBeenCalledTimes(3);
  });

  it('does not reuse cached answers for filler segments with nothing to talk about', async () => {
    const radio = vi.fn(async () => goodSegment);
    const r = router(fakeProvider('remote', { radio }));
    await r.radio(radioReq({ seed: 1 }));
    await r.radio(radioReq({ seed: 2 }));
    expect(radio).toHaveBeenCalledTimes(2);
  });
});

describe('AIRouter gig validation', () => {
  it('accepts a remote gig that targets known landmarks and sets source and a unique id', async () => {
    const r = router(fakeProvider('remote', { gig: async () => goodGig() }));
    const a = await r.gig(gigReq());
    const b = await r.gig(gigReq({ seed: 2 }));
    expect(a.source).toBe('remote');
    expect(a.id).not.toBe('same-id');
    expect(a.id).not.toBe(b.id);
  });

  it('rejects a gig with an unknown landmark and answers from templates instead', async () => {
    const r = router(fakeProvider('remote', { gig: async () => goodGig('atlantis') }));
    const spec = await r.gig(gigReq());
    expect(spec.source).toBe('template');
    expect(r.stats.failures.remote).toBe(1);
    expect(r.stats.lastError).toBeNull();
    for (const s of spec.steps) expect(gigReq().world.landmarks.map((l) => l.id)).toContain(s.at);
  });

  it('range-checks ix targets against intersectionCount', async () => {
    const ok = router(fakeProvider('remote', { gig: async () => goodGig('ix:29') }));
    expect((await ok.gig(gigReq())).source).toBe('remote');
    const out = router(fakeProvider('remote', { gig: async () => goodGig('ix:30') }));
    expect((await out.gig(gigReq())).source).toBe('template');
    const none = router(fakeProvider('remote', { gig: async () => goodGig('ix:1') }));
    expect((await none.gig(gigReq({ world: gigWorld({ intersectionCount: undefined }) }))).source).toBe('template');
  });

  it('rejects a smash gig without a target and repairs a getaway without loseHeatFrom', async () => {
    const smash = router(fakeProvider('remote', { gig: async () => goodGig('burger_shack', { type: 'smash' }) }));
    expect((await smash.gig(gigReq())).source).toBe('template');
    const getaway = router(fakeProvider('remote', { gig: async () => goodGig('burger_shack', { type: 'getaway' }) }));
    const spec = await getaway.gig(gigReq());
    expect(spec.source).toBe('remote');
    expect(spec.rules.loseHeatFrom).toBe(2);
  });

  it('rejects out-of-range payouts and unknown prop kinds via the schema', async () => {
    const rich = router(fakeProvider('remote', { gig: async () => goodGig('burger_shack', { payout: 999999 }) }));
    expect((await rich.gig(gigReq())).source).toBe('template');
    const prop = router(fakeProvider('remote', { gig: async () => goodGig('burger_shack', { type: 'smash', rules: { smashTarget: { kind: 'tank', count: 2 } } }) }));
    expect((await prop.gig(gigReq())).source).toBe('template');
  });

  it('replaces an invented giver with a known one', async () => {
    const r = router(fakeProvider('remote', { gig: async () => goodGig('burger_shack', { giver: 'Totally Invented' }) }));
    expect((await r.gig(gigReq())).giver).toBe('Saffron Delgado');
  });
});

describe('AIRouter NPC', () => {
  it('validates NPC replies and falls back on a bad action verb', async () => {
    const good = router(fakeProvider('remote', { npc: async () => goodNpc }));
    expect((await good.npc(npcReq())).source).toBe('remote');
    const bad = router(fakeProvider('remote', { npc: async () => ({ ...goodNpc, action: 'give_all_money' }) }));
    expect((await bad.npc(npcReq())).source).toBe('template');
  });
});

describe('RemoteProvider', () => {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  it('posts the request with a session header and returns the JSON', async () => {
    const fetchImpl = vi.fn(async () => json(200, goodSegment));
    const p = new RemoteProvider({ baseUrl: 'http://x.test/', fetchImpl: fetchImpl as unknown as typeof fetch });
    const ctl = new AbortController();
    expect(await p.radio(radioReq(), ctl.signal)).toEqual(goodSegment);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://x.test/api/radio');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['x-session-id']).toMatch(/^[0-9a-f]{24}$/);
    expect(JSON.parse(init.body as string).kind).toBe('dj');
    expect(init.signal).toBe(ctl.signal);
  });

  it('on 429 budget_spent becomes unavailable until the next UTC midnight', async () => {
    let now = Date.UTC(2026, 11, 11, 15, 0, 0);
    const fetchImpl = async () => json(429, { error: 'budget_spent' });
    const p = new RemoteProvider({ baseUrl: 'http://x.test', fetchImpl: fetchImpl as unknown as typeof fetch, now: () => now });
    await expect(p.gig(gigReq(), new AbortController().signal)).rejects.toBeInstanceOf(BudgetSpentError);
    expect(p.available()).toBe(false);
    now = Date.UTC(2026, 11, 11, 23, 59, 59);
    expect(p.available()).toBe(false);
    now = nextUtcMidnight(now);
    expect(now).toBe(Date.UTC(2026, 11, 12));
    expect(p.available()).toBe(true);
  });

  it('treats other 429s and 5xx as plain failures, pausing after three in a row', async () => {
    let now = 1_000_000;
    const fetchImpl = async () => json(429, { error: 'rate_limited' });
    const p = new RemoteProvider({ baseUrl: 'http://x.test', fetchImpl: fetchImpl as unknown as typeof fetch, now: () => now });
    for (let i = 0; i < 3; i++) await expect(p.npc(npcReq(), new AbortController().signal)).rejects.toThrow(/429/);
    expect(p.available()).toBe(false);
    now += 31_000;
    expect(p.available()).toBe(true);
  });

  it('rejects when fetch is aborted', async () => {
    const fetchImpl = (_u: string, init: RequestInit) =>
      new Promise<Response>((_res, rej) => init.signal!.addEventListener('abort', () => rej(new Error('aborted'))));
    const p = new RemoteProvider({ baseUrl: 'http://x.test', fetchImpl: fetchImpl as unknown as typeof fetch });
    const ctl = new AbortController();
    const pending = p.radio(radioReq(), ctl.signal);
    ctl.abort();
    await expect(pending).rejects.toThrow('aborted');
  });

  it('integrates with the router: a dead server means templates, not errors', async () => {
    const fetchImpl = async () => json(500, {});
    const p = new RemoteProvider({ baseUrl: 'http://x.test', fetchImpl: fetchImpl as unknown as typeof fetch });
    const r = new AIRouter({ providers: [p] });
    const seg = await r.radio(radioReq({ facts: facts({ beats: ['the Teal Comet guy hit a wall'] }) }));
    expect(seg.source).toBe('template');
  });
});
