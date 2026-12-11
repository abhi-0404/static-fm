import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/sim/sim';
import type { GigSpec, SimApi } from '../../src/sim/types';
import { clearVehicles, enterStarterCar, eventsOf, runTicks } from './simHelpers';

function gig(id: string, patch: Partial<GigSpec> = {}): GigSpec {
  return {
    id,
    type: 'delivery',
    title: `Gig ${id}`,
    giver: 'Mama Gravy',
    brief: 'Take this there.',
    steps: [
      { label: 'Pick up the parcel', at: 'burger_shack', timeLimit: 0 },
      { label: 'Drop it at the pier', at: 'pier', timeLimit: 0 },
    ],
    payout: 400,
    rules: {},
    source: 'template',
    ...patch,
  };
}

function goTo(sim: SimApi, at: string): void {
  sim.teleport(sim.resolveTarget(at)!);
  runTicks(sim, 2);
}

describe('gig board', () => {
  it('resolves landmark and intersection targets, and rejects unknown ones', () => {
    const sim = createSim(1);
    expect(sim.resolveTarget('pier')).toEqual(sim.state.world.landmarks.find((l) => l.id === 'pier')!.pos);
    expect(sim.resolveTarget('ix:3')).toEqual(sim.state.world.intersections[3]);
    expect(sim.resolveTarget('ix:9999')).toBeNull();
    expect(sim.resolveTarget('nowhere')).toBeNull();
  });

  it('keeps at most 4 offers, drops duplicates and invalid gigs', () => {
    const sim = createSim(1);
    for (let i = 0; i < 6; i++) sim.addOffer(gig(`g${i}`));
    sim.addOffer(gig('g5'));
    sim.addOffer(gig('bad', { steps: [{ label: 'x', at: 'atlantis', timeLimit: 0 }] }));
    sim.addOffer(gig('empty', { steps: [] }));
    expect(sim.state.offers.map((o) => o.id)).toEqual(['g2', 'g3', 'g4', 'g5']);
  });

  it('starts only known offers, one at a time', () => {
    const sim = createSim(1);
    sim.addOffer(gig('a'));
    sim.addOffer(gig('b'));
    expect(sim.startGig('zzz')).toBe(false);
    expect(sim.startGig('a')).toBe(true);
    expect(sim.startGig('b')).toBe(false);
    expect(sim.state.offers.map((o) => o.id)).toEqual(['b']);
    expect(eventsOf(sim, 'gig_started')[0]).toMatchObject({ gigId: 'a', giver: 'Mama Gravy' });
  });
});

describe('gig runtime', () => {
  it('completes after every step, pays out with a speed bonus and emits the story', () => {
    const sim = createSim(1);
    sim.addOffer(gig('run', { steps: [
      { label: 'Pick up the parcel', at: 'burger_shack', timeLimit: 120 },
      { label: 'Drop it at the pier', at: 'pier', timeLimit: 120 },
    ] }));
    const cash = sim.state.player.cash;
    sim.startGig('run');
    goTo(sim, 'burger_shack');
    expect(sim.state.gig!.stepIndex).toBe(1);
    goTo(sim, 'pier');
    expect(sim.state.gig!.status).toBe('done');
    const done = eventsOf(sim, 'gig_completed')[0]!;
    expect(done.payout).toBe(400);
    expect(done.bonus).toBe(80);
    expect(sim.state.player.cash).toBe(cash + 480);
    expect(sim.state.stats.gigsDone).toBe(1);
    // gig_step announces the NEW current step only: no event after the final step.
    expect(eventsOf(sim, 'gig_step').map((e) => [e.step, e.of, e.label])).toEqual([[2, 2, 'Drop it at the pier']]);
    expect(eventsOf(sim, 'cash_changed')[0]).toMatchObject({ delta: 480 });
    runTicks(sim, 60 * 5);
    expect(sim.state.gig).toBeNull();
  });

  it('fails when a step runs out of time', () => {
    const sim = createSim(1);
    sim.addOffer(gig('slow', { steps: [{ label: 'Hurry', at: 'pier', timeLimit: 2 }] }));
    sim.startGig('slow');
    runTicks(sim, 60 * 3);
    expect(sim.state.gig!.status).toBe('failed');
    expect(eventsOf(sim, 'gig_failed')[0]).toMatchObject({ gigId: 'slow', reason: 'ran out of time' });
    expect(eventsOf(sim, 'gig_completed')).toHaveLength(0);
  });

  it('fails when heat goes above the allowed maximum', () => {
    const sim = createSim(1);
    sim.addOffer(gig('quiet', { rules: { maxHeat: 1 } }));
    sim.startGig('quiet');
    sim.setHeat(2);
    runTicks(sim, 2);
    expect(eventsOf(sim, 'gig_failed')[0]!.reason).toMatch(/heat/);
  });

  it('counts smashed props of the target kind and needs the full quota', () => {
    const sim = createSim(1);
    sim.addOffer(gig('smash', { type: 'smash', steps: [{ label: 'Get to the market', at: 'fish_market', timeLimit: 0 }], rules: { smashTarget: { kind: 'fruit_stand', count: 2 } } }));
    sim.startGig('smash');
    const smash = (prop: 'fruit_stand' | 'cone'): void => sim.events.emit({ type: 'prop_smashed', t: sim.state.time, prop, street: 'x' });
    smash('cone');
    smash('fruit_stand');
    goTo(sim, 'fish_market');
    expect(sim.state.gig!.status).toBe('active');
    smash('fruit_stand');
    runTicks(sim, 2);
    expect(sim.state.gig!.status).toBe('done');
    expect(sim.state.gig!.smashed).toBe(2);
  });

  it('getaway sets the starting heat and completes only once heat is gone', () => {
    const sim = createSim(1);
    sim.addOffer(gig('flee', { type: 'getaway', steps: [{ label: 'Reach the hideout', at: 'junkyard', timeLimit: 0 }], rules: { loseHeatFrom: 3 } }));
    sim.startGig('flee');
    expect(sim.state.player.heat).toBe(3);
    goTo(sim, 'junkyard');
    expect(sim.state.gig!.status).toBe('active');
    sim.setHeat(0);
    runTicks(sim, 2);
    expect(sim.state.gig!.status).toBe('done');
  });

  it('the no-damage bonus is lost when the car is wrecked during the gig', () => {
    const sim = createSim(1);
    const car = enterStarterCar(sim);
    clearVehicles(sim, [car]);
    sim.addOffer(gig('careful', { rules: { noDamage: true }, steps: [{ label: 'Go', at: 'pier', timeLimit: 0 }] }));
    sim.addOffer(gig('careful2', { rules: { noDamage: true }, steps: [{ label: 'Go', at: 'pier', timeLimit: 0 }] }));
    sim.startGig('careful');
    car.damage = 0.5;
    runTicks(sim, 2);
    goTo(sim, 'pier');
    expect(eventsOf(sim, 'gig_completed')[0]!.bonus).toBe(0);
    runTicks(sim, 60 * 5);
    sim.startGig('careful2');
    runTicks(sim, 2);
    goTo(sim, 'pier');
    expect(eventsOf(sim, 'gig_completed')[1]!.bonus).toBe(100);
  });

  it('pays the payout in state.gig.spec at completion time, not the one at start', () => {
    const sim = createSim(1);
    sim.events.on('gig_started', () => {
      sim.state.gig!.spec.payout = 300;
    });
    sim.addOffer(gig('discount', { steps: [{ label: 'Go', at: 'pier', timeLimit: 0 }] }));
    sim.startGig('discount');
    goTo(sim, 'pier');
    expect(eventsOf(sim, 'gig_completed')[0]!.payout).toBe(300);
  });

  it('gig_step carries the new step index and label, never exceeds the total, and is silent after the last step', () => {
    const sim = createSim(1);
    sim.addOffer(gig('three', { steps: [
      { label: 'One', at: 'burger_shack', timeLimit: 0 },
      { label: 'Two', at: 'pier', timeLimit: 0 },
      { label: 'Three', at: 'fish_market', timeLimit: 0 },
    ] }));
    sim.startGig('three');
    goTo(sim, 'burger_shack');
    goTo(sim, 'pier');
    goTo(sim, 'fish_market');
    const steps = eventsOf(sim, 'gig_step');
    expect(steps.map((e) => [e.step, e.of, e.label])).toEqual([[2, 3, 'Two'], [3, 3, 'Three']]);
    for (const e of steps) expect(e.step).toBeLessThanOrEqual(e.of);
    expect(sim.state.gig!.status).toBe('done');
  });

  it('exposes the extra-goal phase and its countdown while the smash quota is pending', () => {
    const sim = createSim(1);
    sim.addOffer(gig('smashy', { type: 'smash', steps: [{ label: 'Get to the market', at: 'fish_market', timeLimit: 0 }], rules: { smashTarget: { kind: 'fruit_stand', count: 2 } } }));
    sim.startGig('smashy');
    expect(sim.state.gig).toMatchObject({ phase: 'steps', extraTime: 0 });
    goTo(sim, 'fish_market');
    runTicks(sim, 60);
    const g = sim.state.gig!;
    expect(g.status).toBe('active');
    expect(g.phase).toBe('extra');
    expect(g.extraTime).toBeGreaterThan(140);
    expect(g.extraTime).toBeLessThan(150);
    expect(eventsOf(sim, 'gig_step')).toHaveLength(0);
  });

  it('abandoning fails the gig', () => {
    const sim = createSim(1);
    sim.addOffer(gig('quit'));
    sim.startGig('quit');
    sim.abandonGig();
    expect(eventsOf(sim, 'gig_failed')[0]!.reason).toBe('abandoned');
  });
});
