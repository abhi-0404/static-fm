/** Gig bot: drives an autopilot through hand-written gigs of every type and expects each to complete. */
import { describe, expect, it } from 'vitest';
import { Autopilot } from '../../src/sim/autopilot';
import { driveToward } from '../../src/sim/drive';
import { dist } from '../../src/sim/math';
import { createSim } from '../../src/sim/sim';
import { NO_INPUT, type GigSpec, type InputState, type SimApi, type Vec2 } from '../../src/sim/types';
import type { DriveInput } from '../../src/sim/vehicle';
import { assertSane, countEvents, pickFleeGoal, report, summarize } from './harness';

const spec = (id: string, type: GigSpec['type'], steps: GigSpec['steps'], payout: number, rules: GigSpec['rules'] = {}): GigSpec => ({
  id,
  type,
  title: `Test ${type}`,
  giver: 'Mama Gravy',
  brief: `Bot run: ${type}`,
  steps,
  payout,
  rules,
  source: 'template',
});

const GIGS: GigSpec[] = [
  spec('delivery', 'delivery', [
    { label: 'Collect the dumplings', at: 'burger_shack', timeLimit: 240 },
    { label: 'Deliver them to the stadium', at: 'stadium', timeLimit: 240 },
  ], 500),
  spec('pickup', 'pickup', [
    { label: 'Fetch the VIP from the mall', at: 'neon_mall', timeLimit: 240 },
    { label: 'Drop the VIP at the lighthouse', at: 'lighthouse', timeLimit: 240 },
  ], 650, { noDamage: true }),
  spec('tour', 'tour', [
    { label: 'Wave at the clock tower', at: 'clock_tower', timeLimit: 240 },
    { label: 'Honk at the observatory', at: 'observatory', timeLimit: 240 },
    { label: 'Cry at the old church', at: 'old_church', timeLimit: 240 },
  ], 800),
  spec('race', 'race', [
    { label: 'Checkpoint one', at: 'ix:10', timeLimit: 150 },
    { label: 'Checkpoint two', at: 'ix:30', timeLimit: 150 },
    { label: 'Finish line', at: 'pier', timeLimit: 150 },
  ], 900, { maxHeat: 5 }),
  spec('getaway', 'getaway', [{ label: 'Reach the container yard', at: 'container_yard', timeLimit: 240 }], 1200, { loseHeatFrom: 1 }),
  spec('smash', 'smash', [{ label: 'Head to the fish market', at: 'fish_market', timeLimit: 0 }], 700, { smashTarget: { kind: 'fruit_stand', count: 2 } }),
];

/** Runs one gig with an autopilot, plus a direct "drive through it" mode for smash targets and a flee mode for getaways. */
class GigBot {
  private readonly pilot: Autopilot;
  /** Used while the police are after us: drives flat out. */
  private readonly runner: Autopilot;
  private readonly aim: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };

  constructor(private readonly sim: SimApi) {
    this.pilot = new Autopilot(sim, { cruise: 30, avoidPolice: true });
    this.runner = new Autopilot(sim, { cruise: 45, avoidPolice: true });
  }

  next(): InputState {
    const { state } = this.sim;
    const gig = state.gig;
    if (!gig || gig.status !== 'active') return NO_INPUT;
    const car = state.vehicles.find((v) => v.id === state.player.vehicleId);
    const step = gig.spec.steps[gig.stepIndex];
    if (!car) {
      this.pilot.setGoal(state.player.pos);
      return this.pilot.next();
    }
    if (!step) {
      // All steps done but a condition is open: shake the cops, or keep smashing.
      return gig.spec.rules.smashTarget ? this.smash(car, gig.spec.rules.smashTarget.kind) : this.flee();
    }
    if (gig.spec.rules.smashTarget && gig.smashed < gig.spec.rules.smashTarget.count) return this.smash(car, gig.spec.rules.smashTarget.kind);
    const pilot = state.player.heat > 0 ? this.runner : this.pilot;
    if (state.tick % 60 === 0 || !pilot.hasGoal) pilot.setGoal(this.sim.resolveTarget(step.at));
    return pilot.next();
  }

  private flee(): InputState {
    if (this.sim.state.tick % 90 === 0 || !this.runner.hasGoal) this.runner.setGoal(pickFleeGoal(this.sim));
    return this.runner.next();
  }

  /** Go to the nearest intact prop of the kind: follow roads until close, then cut across the pavement. */
  private smash(car: { pos: Vec2; vel: Vec2 } & Parameters<typeof driveToward>[0], kind: string): InputState {
    const prop = this.sim.state.props
      .filter((p) => p.kind === kind && !p.smashed)
      .sort((a, b) => dist(a.pos, car.pos) - dist(b.pos, car.pos))[0];
    if (!prop) return this.pilot.next();
    if (dist(prop.pos, car.pos) > 30) {
      if (this.sim.state.tick % 60 === 0) this.pilot.setGoal(prop.pos);
      return this.pilot.next();
    }
    driveToward(car, prop.pos, 9, this.aim);
    return { ...NO_INPUT, throttle: this.aim.throttle, brake: this.aim.brake, steer: this.aim.steer };
  }
}

/** Plays a gig; like a real player, retries (up to 3 attempts) when the police bust the bot mid-gig. */
function playGig(seed: number, gig: GigSpec): { done: boolean; attempts: number; ticks: number; elapsedMs: number; counts: Record<string, number>; cashDelta: number } {
  const sim = createSim(seed);
  const counts = countEvents(sim);
  const bot = new GigBot(sim);
  const walker = new Autopilot(sim, { avoidPolice: true });
  const start = performance.now();
  const startCash = sim.state.player.cash;
  let ticks = 0;
  let attempts = 0;
  while (attempts < 3 && (counts['gig_completed'] ?? 0) === 0) {
    attempts++;
    // Get into a car first (also after a bust, which leaves the bot on foot at police HQ).
    walker.setGoal(sim.state.player.pos);
    for (let i = 0; i < 1800 && sim.state.player.mode === 'foot'; i++, ticks++) {
      walker.setGoal(sim.state.player.pos);
      sim.step(walker.next());
    }
    expect(sim.state.player.mode).toBe('vehicle');
    sim.addOffer({ ...gig, id: `${gig.id}-${attempts}` });
    expect(sim.startGig(`${gig.id}-${attempts}`)).toBe(true);
    for (let t = 0; t < 60 * 400 && sim.state.gig?.status === 'active'; t++, ticks++) {
      sim.step(bot.next());
      if (ticks % 5 === 0) assertSane(sim, `gig ${gig.id} tick ${ticks}`);
    }
    // Let a failed gig clear and the busted screen pass.
    for (let t = 0; t < 60 * 5; t++, ticks++) sim.step(NO_INPUT);
  }
  return { done: (counts['gig_completed'] ?? 0) > 0, attempts, ticks, elapsedMs: performance.now() - start, counts, cashDelta: sim.state.player.cash - startCash };
}

describe('gig bot', () => {
  it.each(GIGS.map((g) => [g.type, g] as const))('completes a %s gig', (_type, gig) => {
    const run = playGig(3, gig);
    report(summarize({ name: `gig:${gig.type}`, ticks: run.ticks, elapsedMs: run.elapsedMs, counts: run.counts }), `attempts=${run.attempts} cash+${run.cashDelta}`);
    expect(run.done, `gig ${gig.id} should complete (events ${JSON.stringify(run.counts)})`).toBe(true);
    expect(run.cashDelta).toBeGreaterThan(0);
  }, 300_000);
});
