import { describe, expect, it, vi } from 'vitest';
import type { AIRouter } from '../../src/ai/router';
import type { RadioRequest, RadioSegment } from '../../src/ai/types';
import type { GameEvent } from '../../src/core/events';
import { HIGH_SALIENCE, aliasFromCar, beatFromEvent, clockString, colorName, phrase, propBurstSalience } from '../../src/radio/beats';
import { RadioDirector, type DirectedSegment } from '../../src/radio/director';
import { emit, makeSim } from './aiFakes';

function setup() {
  const sim = makeSim();
  const requests: RadioRequest[] = [];
  const ai = {
    radio: vi.fn(async (req: RadioRequest): Promise<RadioSegment> => {
      requests.push(req);
      return { kind: req.kind, lines: [{ speaker: 'Dusty Velour', voice: 'host', text: `line ${requests.length}` }], source: 'template' };
    }),
  } as unknown as AIRouter;
  const director = new RadioDirector(sim, ai, { intro: false });
  const aired: DirectedSegment[] = [];
  director.onSegment((d) => aired.push(d));
  /** Advance sim time in 0.1 s steps, updating the director, letting promises settle. */
  const run = async (seconds: number, queueDepth = 0) => {
    const steps = Math.round(seconds * 10);
    for (let i = 0; i < steps; i++) {
      sim.state.time += 0.1;
      director.update(0.1, queueDepth);
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  return { sim, director, requests, aired, run, ai };
}

const bust = (t: number): GameEvent => ({ type: 'chase_ended', t, outcome: 'busted', duration: 31, street: 'Noodle Street' });
const prop = (t: number, street = 'Gullwing Ave', p: 'hydrant' | 'mailbox' = 'hydrant'): GameEvent => ({ type: 'prop_smashed', t, prop: p, street });

describe('RadioDirector session intro', () => {
  function withIntro() {
    const sim = makeSim({ time: 0 });
    const calls: { req: RadioRequest; opts?: { maxMs?: number } }[] = [];
    const ai = {
      radio: vi.fn(async (req: RadioRequest, opts?: { maxMs?: number }): Promise<RadioSegment> => {
        calls.push({ req, opts });
        return { kind: req.kind, lines: [{ speaker: 'Dusty Velour', voice: 'host', text: 'Welcome to the station.' }], source: 'template' };
      }),
    } as unknown as AIRouter;
    const director = new RadioDirector(sim, ai);
    const aired: DirectedSegment[] = [];
    director.onSegment((d) => aired.push(d));
    return { sim, director, calls, aired };
  }

  it('requests a dj segment with an intro beat on the first update, urgent so it is never dropped as stale', async () => {
    const { director, calls, aired } = withIntro();
    director.update(0.016);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(1);
    const { req, opts } = calls[0]!;
    expect(req.kind).toBe('dj');
    expect(req.facts.beatData).toEqual([{ kind: 'intro' }]);
    expect(req.facts.beats[0]).toContain('Port Halcyon');
    expect(req.facts.callbacks).toEqual([]);
    expect(req.facts.timeOfDay).toBe('10:30 PM');
    expect(opts?.maxMs).toBeLessThanOrEqual(2000);
    expect(aired).toHaveLength(1);
    expect(aired[0]).toMatchObject({ urgent: true, salience: 0 });
  });

  it('happens once; later updates do not repeat it', async () => {
    const { sim, director, calls } = withIntro();
    for (let i = 0; i < 50; i++) {
      sim.state.time += 0.1;
      director.update(0.1, 1);
      await Promise.resolve();
      await Promise.resolve();
    }
    expect(calls.filter((c) => c.req.facts.beatData?.[0]?.kind === 'intro')).toHaveLength(1);
  });

  it('does not touch the player beats: they remain pending for later segments', async () => {
    const { sim, director, calls } = withIntro();
    emit(sim, prop(0.05));
    director.update(0.016);
    await Promise.resolve();
    expect(calls[0]!.req.facts.beats).toHaveLength(1);
    expect(director.pendingBeats()).toHaveLength(1);
  });
});

describe('beat helpers', () => {
  it('scores events by importance', () => {
    const s = (e: GameEvent) => beatFromEvent(e)?.salience ?? 0;
    expect(s(bust(1))).toBe(10);
    expect(s({ type: 'chase_ended', t: 1, outcome: 'escaped', duration: 9, street: 'x' })).toBe(9);
    expect(s({ type: 'gig_completed', t: 1, gigId: 'g', title: 't', payout: 200, bonus: 0, time: 40 })).toBe(8);
    expect(s({ type: 'big_air', t: 1, airTime: 1.4, street: 'x' })).toBe(7);
    expect(s({ type: 'crash', t: 1, speed: 20, target: 'cop', street: 'x', district: 'd' })).toBe(7);
    expect(s({ type: 'crash', t: 1, speed: 9, target: 'building', street: 'x', district: 'd' })).toBe(4);
    expect(s({ type: 'district_entered', t: 1, district: 'd' })).toBe(2);
    expect(propBurstSalience(1)).toBe(3);
    expect(propBurstSalience(4)).toBeGreaterThanOrEqual(HIGH_SALIENCE);
  });

  it('ignores trivial events', () => {
    expect(beatFromEvent({ type: 'crash', t: 1, speed: 2, target: 'wall', street: 'x', district: 'd' })).toBeUndefined();
    expect(beatFromEvent({ type: 'big_air', t: 1, airTime: 0.4, street: 'x' })).toBeUndefined();
    expect(beatFromEvent({ type: 'car_taken', t: 1, model: 'm', color: '#fff', street: 's', stolen: false })).toBeUndefined();
    expect(beatFromEvent({ type: 'cash_changed', t: 1, cash: 5, delta: 5, reason: 'x' })).toBeUndefined();
    // gig_step (fires when a step is completed and a next step exists; step = NEW 1-based index) is a HUD event, not radio material.
    expect(beatFromEvent({ type: 'gig_step', t: 1, gigId: 'g', step: 2, of: 3, label: 'Next stop' })).toBeUndefined();
  });

  it('names colours, aliases and clock times', () => {
    expect(colorName('#2a9d8f')).toBe('teal');
    expect(colorName('#e63946')).toBe('red');
    expect(colorName('#222222')).toBe('black');
    expect(colorName('Purple')).toBe('purple');
    expect(aliasFromCar('Vesta Comet', '#2a9d8f')).toBe('the Teal Comet guy');
    expect(clockString(0)).toBe('10:30 PM');
    expect(clockString(60)).toBe('10:45 PM');
    expect(clockString(60 * 20)).toBe('3:30 AM');
  });

  it('phrases beats with real numbers', () => {
    expect(phrase({ kind: 'props', street: 'Gullwing Ave', thing: 'hydrant', count: 4, nth: 3 }, 'the Teal Comet guy')).toBe(
      'the Teal Comet guy smashed 4 hydrants on Gullwing Ave (the third hydrant there tonight)',
    );
  });
});

describe('RadioDirector timing and salience', () => {
  it('airs a high-salience moment within about 1.5 s, marked urgent', async () => {
    const { sim, requests, aired, run } = setup();
    emit(sim, bust(sim.state.time + 0.05));
    await run(1);
    expect(requests).toHaveLength(0);
    await run(0.8);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.facts.beats[0]).toContain('got busted on Noodle Street after a 31 second chase');
    expect(requests[0]!.facts.beatData![0]!.kind).toBe('busted');
    expect(aired).toHaveLength(1);
    expect(aired[0]!.urgent).toBe(true);
    expect(aired[0]!.salience).toBe(10);
  });

  it('interrupts even when the station queue is busy', async () => {
    const { sim, requests, run } = setup();
    emit(sim, bust(0.1));
    await run(2, 3);
    expect(requests).toHaveLength(1);
  });

  it('folds a burst of smashes into one beat and interrupts once it is big enough', async () => {
    const { sim, requests, run } = setup();
    emit(sim, prop(0.5));
    await run(0.3);
    emit(sim, prop(1.5));
    emit(sim, prop(3));
    emit(sim, prop(4.5));
    await run(3);
    expect(requests).toHaveLength(1);
    const facts = requests[0]!.facts;
    expect(facts.beats).toHaveLength(1);
    expect(facts.beatData![0]).toMatchObject({ kind: 'props', count: 4, thing: 'hydrant', street: 'Gullwing Ave', nth: 4 });
    expect(facts.beats[0]).toContain('smashed 4 hydrants on Gullwing Ave');
  });

  it('keeps a running tally for callbacks ("the Nth hydrant on this street tonight")', async () => {
    const { sim, requests, run } = setup();
    for (const t of [1, 2, 3, 4]) emit(sim, prop(t));
    await run(5);
    for (const t of [30, 31, 32, 33]) emit(sim, prop(t));
    await run(5);
    expect(requests.length).toBeGreaterThanOrEqual(2);
    const second = requests[1]!.facts;
    expect(second.beatData![0]!.nth).toBe(8);
    expect(second.beats[0]).toContain('the eighth hydrant there tonight');
    expect(second.callbacks[0]).toContain('smashed 4 hydrants');
  });

  it('does not interrupt for small events, but airs a soft moment after a few seconds', async () => {
    const { sim, requests, run } = setup();
    emit(sim, { type: 'crash', t: 0.1, speed: 9, target: 'car', street: 'Tide Lane', district: 'Old Harbor' });
    await run(2);
    expect(requests).toHaveLength(0);
    await run(2);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.kind).toBe('dj');
  });

  it('airs a filler every 35 to 60 s when nothing happens, never twice the same kind in a row', async () => {
    const { requests, aired, run } = setup();
    await run(400);
    const times = aired.map((a) => a.createdAt);
    expect(requests.length).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < times.length; i++) {
      const gap = times[i]! - times[i - 1]!;
      expect(gap).toBeGreaterThanOrEqual(34.9);
      expect(gap).toBeLessThanOrEqual(60.3);
      expect(requests[i]!.kind).not.toBe(requests[i - 1]!.kind);
    }
    expect(new Set(requests.map((r) => r.kind)).size).toBeGreaterThanOrEqual(3);
    expect(aired.every((a) => !a.urgent)).toBe(true);
  });

  it('holds fillers while the station queue is not empty', async () => {
    const { requests, run } = setup();
    await run(120, 2);
    expect(requests).toHaveLength(0);
  });

  it('never talks over itself: one request in flight at a time', async () => {
    const sim = makeSim();
    let release: () => void = () => undefined;
    const ai = {
      radio: vi.fn(
        (req: RadioRequest) =>
          new Promise<RadioSegment>((resolve) => {
            release = () => resolve({ kind: req.kind, lines: [{ speaker: 'a', voice: 'host', text: 'hello there' }], source: 'template' });
          }),
      ),
    } as unknown as AIRouter;
    const director = new RadioDirector(sim, ai);
    emit(sim, bust(0.1));
    for (let i = 0; i < 30; i++) {
      sim.state.time += 0.1;
      director.update(0.1);
    }
    emit(sim, bust(sim.state.time));
    for (let i = 0; i < 30; i++) {
      sim.state.time += 0.1;
      director.update(0.1);
    }
    expect(ai.radio).toHaveBeenCalledTimes(1);
    release();
  });
});

describe('RadioDirector memory and alias', () => {
  it('assigns the alias once from the first car and keeps it', async () => {
    const { sim, director, requests, run } = setup();
    expect(director.alias).toBe('the Mystery Motorist');
    emit(sim, { type: 'car_taken', t: 1, model: 'Vesta Comet', color: '#2a9d8f', street: 'Gullwing Ave', stolen: true });
    emit(sim, { type: 'car_taken', t: 5, model: 'Brisk Taxi', color: '#ffd166', street: 'Gullwing Ave', stolen: true });
    expect(director.alias).toBe('the Teal Comet guy');
    emit(sim, bust(6));
    await run(8);
    expect(requests[0]!.facts.playerAlias).toBe('the Teal Comet guy');
  });

  it('turns aired beats into callbacks and drops stale unaired ones', async () => {
    const { sim, requests, run, director } = setup();
    emit(sim, { type: 'chase_ended', t: 1, outcome: 'escaped', duration: 20, street: 'Harbor Road' });
    await run(3);
    emit(sim, { type: 'landmark_visited', t: 5, landmarkId: 'lighthouse', landmarkName: 'Old Lighthouse' });
    await run(60);
    const later = requests.find((r) => r.facts.callbacks.some((c) => c.includes('shook the cops')));
    expect(later).toBeDefined();
    expect(director.pendingBeats().length).toBe(0);
  });

  it('records what actually aired so the model can avoid repeating it', async () => {
    const { sim, aired, director, requests, run } = setup();
    emit(sim, bust(0.1));
    await run(3);
    director.markAired(aired[0]!);
    emit(sim, bust(sim.state.time + 0.1));
    await run(6);
    expect(requests[1]!.facts.recentLines).toEqual(['line 1']);
  });

  it('stops listening after dispose', async () => {
    const { sim, director, requests, run } = setup();
    director.dispose();
    emit(sim, bust(0.1));
    await run(3);
    expect(requests).toHaveLength(0);
  });
});
