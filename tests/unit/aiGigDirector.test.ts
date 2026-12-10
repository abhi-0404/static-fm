import { describe, expect, it } from 'vitest';
import { AIRouter } from '../../src/ai/router';
import { GigSpecSchema } from '../../src/ai/types';
import { GigDirector } from '../../src/game/gigDirector';
import type { GigSpec } from '../../src/sim/types';
import { emit, flush, LANDMARKS, makeSim } from './aiFakes';

const make = (over: Parameters<typeof makeSim>[0] = {}) => {
  const sim = makeSim(over);
  const director = new GigDirector(sim, new AIRouter());
  return { sim, director };
};

async function fillBoard(director: GigDirector): Promise<void> {
  for (let i = 0; i < 40; i++) {
    director.update(0.5);
    await flush();
  }
}

describe('GigDirector', () => {
  it('keeps three varied, valid offers on the board', async () => {
    const { sim, director } = make();
    await fillBoard(director);
    expect(sim.offers).toHaveLength(3);
    expect(new Set(sim.offers.map((o) => o.type)).size).toBe(3);
    expect(new Set(sim.offers.map((o) => o.id)).size).toBe(3);
    const ids = LANDMARKS.map((l) => l.id);
    for (const o of sim.offers) {
      expect(GigSpecSchema.safeParse(o).success).toBe(true);
      expect(o.source).toBe('template');
      for (const s of o.steps) expect(ids).toContain(s.at);
    }
  });

  it('refills the board when an offer is taken, and stops at three', async () => {
    const { sim, director } = make();
    await fillBoard(director);
    sim.offers.shift();
    await fillBoard(director);
    expect(sim.offers).toHaveLength(3);
    await fillBoard(director);
    expect(sim.offers).toHaveLength(3);
  });

  it('requestGig adds an offer from the named giver, scaled by the payout multiplier', async () => {
    const { sim, director } = make();
    await director.requestGig('Pip Ostrander');
    await director.requestGig('Pip Ostrander', { payoutMultiplier: 2 });
    expect(sim.offers.map((o) => o.giver)).toEqual(['Pip Ostrander', 'Pip Ostrander']);
    expect(sim.addOffer).toHaveBeenCalledTimes(2);
    expect(sim.offers.every((o) => o.payout <= 5000)).toBe(true);
  });

  it('multiplies exactly: same seed, double pay', async () => {
    const a = make();
    const b = make();
    await a.director.requestGig('X');
    await b.director.requestGig('X', { payoutMultiplier: 2 });
    expect(b.sim.offers[0]!.payout).toBeGreaterThanOrEqual(a.sim.offers[0]!.payout * 2 - 10);
    expect(b.sim.offers[0]!.payout).toBeLessThanOrEqual(a.sim.offers[0]!.payout * 2 + 10);
  });

  it('gets harder as gigs are completed: better pay and tougher rules', async () => {
    const avg = async (gigsDone: number) => {
      const { sim, director } = make({ gigsDone });
      for (let i = 0; i < 18; i++) {
        sim.offers.length = 0;
        await director.requestGig();
      }
      return sim.offers.reduce((s, o) => s + o.payout, 0) / sim.offers.length;
    };
    expect(await avg(15)).toBeGreaterThan((await avg(0)) * 1.4);
  });

  it('applies a pending discount to the next gig that starts, once', () => {
    const { sim, director } = make();
    director.boostNextPayout(1.2);
    const spec = { id: 'g', payout: 500 } as GigSpec;
    (sim.state as { gig: unknown }).gig = { spec };
    emit(sim, { type: 'gig_started', t: 1, gigId: 'g', title: 't', giver: 'x' });
    expect((sim.state as unknown as { gig: { spec: GigSpec } }).gig.spec.payout).toBe(600);
    (sim.state as unknown as { gig: { spec: GigSpec } }).gig.spec = { id: 'g2', payout: 500 } as GigSpec;
    emit(sim, { type: 'gig_started', t: 2, gigId: 'g2', title: 't', giver: 'x' });
    expect((sim.state as unknown as { gig: { spec: GigSpec } }).gig.spec.payout).toBe(500);
  });

  it('keeps working when the AI is down (template fallback)', async () => {
    const sim = makeSim();
    const director = new GigDirector(sim, new AIRouter({ remoteUrl: 'http://127.0.0.1:9', timeoutMs: 50 }));
    await director.requestGig();
    expect(sim.offers).toHaveLength(1);
  });
});
