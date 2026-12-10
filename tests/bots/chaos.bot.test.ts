/**
 * Chaos bot: rams police cars and smashes props until heat reaches 3 stars, then flees along the road graph.
 * If it is still being chased after a minute it gives up and parks. Both endings (escaped, busted) must happen
 * cleanly and the chase must always end.
 */
import { describe, expect, it } from 'vitest';
import { Autopilot } from '../../src/sim/autopilot';
import { driveToward } from '../../src/sim/drive';
import { dist } from '../../src/sim/math';
import { createSim } from '../../src/sim/sim';
import { NO_INPUT, type InputState, type SimApi, type Vehicle } from '../../src/sim/types';
import type { DriveInput } from '../../src/sim/vehicle';
import { type BotRun, assertSane, countEvents, pickFleeGoal, report, summarize } from './harness';

const CHAOS_LIMIT_TICKS = 60 * 90;
const FLEE_LIMIT_TICKS = 60 * 75;

type Phase = 'chaos' | 'flee' | 'surrender';

class ChaosBot {
  phase: Phase = 'chaos';
  peakHeat = 0;
  private fleeStart = 0;
  private stalled = 0;
  private reversing = 0;
  private readonly pilot: Autopilot;
  private readonly aim: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };

  constructor(
    private readonly sim: SimApi,
    private readonly targetHeat: number,
  ) {
    this.pilot = new Autopilot(sim, { cruise: 36, avoidPolice: false, arriveRadius: 3 });
  }

  next(): InputState {
    const { state } = this.sim;
    const { player } = state;
    this.peakHeat = Math.max(this.peakHeat, player.heat);
    if (this.phase === 'chaos' && player.heat >= this.targetHeat) {
      this.phase = 'flee';
      this.fleeStart = state.tick;
    }
    if (this.phase === 'flee' && state.tick - this.fleeStart > FLEE_LIMIT_TICKS) this.phase = 'surrender';
    if (player.mode === 'foot' || player.busted) {
      // Autopilot walks to the nearest car whenever it has any goal.
      this.pilot.setGoal(player.pos);
      return this.pilot.next();
    }
    switch (this.phase) {
      case 'chaos':
        return this.ram();
      case 'flee':
        if (state.tick % 90 === 0) this.pilot.setGoal(pickFleeGoal(this.sim));
        return this.pilot.next();
      case 'surrender':
        return { ...NO_INPUT, brake: 0, handbrake: true };
    }
  }

  /** Drive straight at the nearest cop (or the nearest prop when no cop is close), full speed. */
  private ram(): InputState {
    const { state } = this.sim;
    const car = state.vehicles.find((v) => v.id === state.player.vehicleId)!;
    // Wedged against a cop: back out for a moment instead of sitting still (sitting still gets you busted).
    this.stalled = Math.hypot(car.vel.x, car.vel.z) < 3 ? this.stalled + 1 : 0;
    if (this.stalled > 20) {
      this.reversing = 50;
      this.stalled = 0;
    }
    if (this.reversing > 0) {
      this.reversing--;
      return { ...NO_INPUT, brake: 1, steer: state.tick % 120 < 60 ? 1 : -1 };
    }
    const cop = nearest(state.vehicles.filter((v) => v.role === 'police'), car);
    if (cop && dist(cop.pos, car.pos) < 60) {
      driveToward(car, cop.pos, 30, this.aim);
      return { ...NO_INPUT, throttle: this.aim.throttle, brake: this.aim.brake, steer: this.aim.steer };
    }
    if (cop && state.tick % 60 === 0) this.pilot.setGoal(cop.pos);
    if (!cop) this.pilot.setGoal({ x: 0, z: 0 });
    return this.pilot.next();
  }
}

function nearest(list: Vehicle[], to: Vehicle): Vehicle | null {
  let best: Vehicle | null = null;
  let bestD = Infinity;
  for (const v of list) {
    const d = dist(v.pos, to.pos);
    if (d < bestD) {
      bestD = d;
      best = v;
    }
  }
  return best;
}

function runChaos(seed: number, targetHeat: number): BotRun & { outcome: string | null; peakHeat: number; endedAt: number } {
  const sim = createSim(seed);
  const counts = countEvents(sim);
  let outcome: string | null = null;
  sim.events.on('chase_ended', (e) => {
    outcome = e.outcome;
  });
  const bot = new ChaosBot(sim, targetHeat);
  const start = performance.now();
  let endedAt = -1;
  const limit = CHAOS_LIMIT_TICKS + FLEE_LIMIT_TICKS + 60 * 40;
  let i = 0;
  for (; i < limit; i++) {
    sim.step(bot.next());
    if (i % 5 === 0) assertSane(sim, `chaos seed ${seed} tick ${i}`);
    if (outcome && endedAt < 0) endedAt = i;
    if (endedAt >= 0 && i > endedAt + 60 * 5) break;
  }
  return { name: `chaos#${seed}`, ticks: i, elapsedMs: performance.now() - start, counts, outcome, peakHeat: bot.peakHeat, endedAt };
}

describe('chaos bot', () => {
  it.each([1, 2, 3])('seed %i: heat reaches 3 stars and the chase always ends', (seed) => {
    const run = runChaos(seed, 3);
    report(summarize(run), `peakHeat=${run.peakHeat.toFixed(2)} outcome=${run.outcome} endedAtTick=${run.endedAt}`);
    expect(run.peakHeat).toBeGreaterThanOrEqual(3);
    expect(run.outcome === 'escaped' || run.outcome === 'busted').toBe(true);
  }, 300_000);

  it('a low-heat chase can be escaped by running away', () => {
    const sim = createSim(4);
    const counts = countEvents(sim);
    const pilot = new Autopilot(sim, { cruise: 40, avoidPolice: false });
    let outcome: string | null = null;
    sim.events.on('chase_ended', (e) => {
      outcome = e.outcome;
    });
    pilot.setGoal({ x: 0, z: 0 });
    for (let i = 0; i < 600 && sim.state.player.mode === 'foot'; i++) sim.step(pilot.next());
    sim.setHeat(1);
    for (let i = 0; i < 60 * 120 && !outcome; i++) {
      if (i % 90 === 0) pilot.setGoal(pickFleeGoal(sim));
      sim.step(pilot.next());
    }
    report(`[bot:escape] outcome=${outcome} events=${JSON.stringify(counts)}`);
    expect(outcome).toBe('escaped');
  }, 300_000);
});
