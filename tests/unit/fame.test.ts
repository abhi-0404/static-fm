import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AIRouter } from '../../src/ai/router';
import type { RadioRequest, RadioSegment } from '../../src/ai/types';
import { AIRouter as RealRouter } from '../../src/ai/router';
import { FAME_TIERS, FameTracker, fameForSegment, tierForPoints, tierName } from '../../src/game/fame';
import { GigDirector } from '../../src/game/gigDirector';
import { RadioStation } from '../../src/radio/station';
import { emit, flush, makeSim } from './aiFakes';

describe('fame points and tiers', () => {
  it('names the five tiers', () => {
    expect(FAME_TIERS.map((t) => t.name)).toEqual(['Who?', 'Local Rumour', 'Caller Favourite', 'Front Page', 'Port Halcyon Legend']);
    expect(tierName(0)).toBe('Who?');
    expect(tierName(99)).toBe('Port Halcyon Legend');
  });

  it('earns nothing for segments that are not about the player, and scales with salience', () => {
    expect(fameForSegment({ salience: 9, about: false })).toBe(0);
    expect(fameForSegment({ salience: 0, about: true })).toBe(0);
    const low = fameForSegment({ salience: 3, about: true });
    const mid = fameForSegment({ salience: 7, about: true });
    const high = fameForSegment({ salience: 10, about: true });
    expect(low).toBeGreaterThanOrEqual(1);
    expect(mid).toBeGreaterThan(low);
    expect(high).toBeGreaterThan(mid);
    expect(fameForSegment({ salience: 99, about: true })).toBe(high);
  });

  it('maps points to tiers at the thresholds', () => {
    expect(tierForPoints(0)).toBe(0);
    expect(tierForPoints(FAME_TIERS[1]!.at - 1)).toBe(0);
    expect(tierForPoints(FAME_TIERS[1]!.at)).toBe(1);
    expect(tierForPoints(FAME_TIERS[4]!.at)).toBe(4);
    expect(tierForPoints(100000)).toBe(4);
  });

  it('accrues from aired segments, reports progress, and fires one tier-up per crossing', () => {
    const fame = new FameTracker();
    const ups: number[] = [];
    fame.onTierUp((s) => ups.push(s.tier));
    expect(fame.snapshot()).toMatchObject({ points: 0, tier: 0, tierName: 'Who?', progress: 0, nextAt: 15 });

    expect(fame.record({ salience: 0, about: false })).toBe(0);
    expect(fame.record({ salience: 5, about: false })).toBe(0);
    expect(ups).toEqual([]);

    // Three salience-7 segments (12 each): 36 points crosses tier 1 once.
    fame.record({ salience: 7, about: true });
    expect(ups).toEqual([]);
    expect(fame.snapshot().progress).toBeCloseTo(12 / 15);
    fame.record({ salience: 7, about: true });
    expect(ups).toEqual([1]);
    expect(fame.snapshot()).toMatchObject({ tier: 1, tierName: 'Local Rumour', nextAt: 60 });
    fame.record({ salience: 7, about: true });
    expect(ups).toEqual([1]);

    // A huge jump over two tiers announces only the tier reached.
    fame.add(200);
    expect(ups).toEqual([1, 3]);
    fame.add(1000);
    expect(ups).toEqual([1, 3, 4]);
    expect(fame.snapshot()).toMatchObject({ tier: 4, progress: 1, nextAt: null });
    fame.add(-5);
    fame.add(Number.NaN);
    expect(fame.snapshot().tier).toBe(4);
  });

  it('survives a throwing listener', () => {
    const fame = new FameTracker();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fame.onTierUp(() => {
      throw new Error('boom');
    });
    expect(() => fame.add(50)).not.toThrow();
    spy.mockRestore();
  });
});

describe('fame gates the gig board', () => {
  it('passes the fame tier into the gig request, and higher tiers pay more', async () => {
    const run = async (tier: number) => {
      const sim = makeSim();
      const router = new RealRouter();
      const seen: number[] = [];
      const gig = router.gig.bind(router);
      router.gig = (req) => {
        seen.push(req.world.fameTier ?? -1);
        return gig(req);
      };
      const director = new GigDirector(sim, router, { fameTier: () => tier });
      await director.requestGig('Saffron Delgado');
      await flush();
      return { seen, offer: sim.offers[0]! };
    };
    const rookie = await run(0);
    const star = await run(4);
    expect(rookie.seen).toEqual([0]);
    expect(star.seen).toEqual([4]);
    expect(star.offer.payout).toBeGreaterThan(rookie.offer.payout);
    const sim = makeSim();
    const plain = new GigDirector(sim, new RealRouter());
    await plain.requestGig();
    expect(sim.offers).toHaveLength(1);
  });
});

describe('the station feeds fame and announces tier-ups', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('reports each aired segment once (with salience and about) and the director writes a fame_up dj segment', async () => {
    const sim = makeSim();
    const requests: RadioRequest[] = [];
    const ai = {
      radio: vi.fn(async (req: RadioRequest): Promise<RadioSegment> => {
        requests.push(req);
        return { kind: req.kind, lines: [{ speaker: 'Dusty Velour', voice: 'host', text: `line ${requests.length}` }], source: 'template' };
      }),
    } as unknown as AIRouter;
    const voice = { name: 'fake', ready: () => true, speak: async () => undefined, stop: () => undefined };
    const station = new RadioStation(sim, ai, voice, { intro: false });
    const fame = new FameTracker();
    station.onAired((a) => void fame.record(a));
    fame.onTierUp((s) => station.announceFameUp(s.tier, s.tierName));
    const aired: { salience: number; about: boolean; special?: string }[] = [];
    station.onAired((a) => aired.push(a));

    const step = async (seconds: number) => {
      for (let i = 0; i < seconds * 10; i++) {
        sim.state.time += 0.1;
        station.update(0.1);
        await vi.advanceTimersByTimeAsync(100);
      }
    };
    // Two big busts: urgent, about the player.
    emit(sim, { type: 'chase_ended', t: sim.state.time, outcome: 'busted', duration: 20, street: 'Noodle Street' });
    await step(6);
    emit(sim, { type: 'chase_ended', t: sim.state.time, outcome: 'busted', duration: 25, street: 'Noodle Street' });
    await step(14);

    const about = aired.filter((a) => a.about);
    expect(about.length).toBeGreaterThanOrEqual(2);
    expect(about.every((a) => a.salience >= 9)).toBe(true);
    expect(fame.snapshot().tier).toBeGreaterThanOrEqual(1);
    // The tier-up was requested as a dj segment with a fame_up beat and aired as a special, not about the player.
    const up = requests.find((r) => r.facts.beatData?.[0]?.kind === 'fame_up');
    expect(up?.kind).toBe('dj');
    expect(up?.facts.beatData?.[0]).toMatchObject({ kind: 'fame_up', title: 'Local Rumour', count: 1 });
    const special = aired.find((a) => a.special === 'fame_up');
    expect(special).toMatchObject({ about: false });
    expect(fame.snapshot().points).toBe(about.reduce((n, a) => n + fameForSegment(a), 0));
  });
});
