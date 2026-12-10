/** Random driver bot: wanders in cars for 8 seeds x 15000 ticks and must never break the sim. */
import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { Autopilot } from '../../src/sim/autopilot';
import { dist } from '../../src/sim/math';
import { createSim } from '../../src/sim/sim';
import { NO_INPUT, type InputState, type SimApi } from '../../src/sim/types';
import { type BotRun, assertSane, countEvents, report, summarize } from './harness';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const TICKS = 15000;

/** Picks a driving manoeuvre every second or two; backs out whenever it stops getting anywhere. */
class RandomDriver {
  private mode: 'cruise' | 'turn' | 'drift' | 'reverse' | 'brake' = 'cruise';
  private until = 0;
  private steer = 0;
  private anchor = { x: 0, z: 0, tick: 0 };
  private stuckSince = -1;
  longestStuck = 0;

  constructor(
    private readonly sim: SimApi,
    private readonly rng: Rng,
    private readonly walker: Autopilot,
  ) {
    walker.setGoal({ x: 0, z: 0 });
  }

  next(): InputState {
    const { player, tick } = this.sim.state;
    if (player.mode === 'foot') {
      if (this.rng.chance(0.002)) return NO_INPUT;
      return this.walker.next();
    }
    this.trackStuck(tick);
    if (tick >= this.until) this.pickMode(tick);
    const base = { ...NO_INPUT };
    switch (this.mode) {
      case 'cruise':
        return { ...base, throttle: 0.9, steer: this.steer * 0.2 };
      case 'turn':
        return { ...base, throttle: 0.6, steer: this.steer };
      case 'drift':
        return { ...base, throttle: 1, steer: this.steer, handbrake: true };
      case 'reverse':
        return { ...base, brake: 1, steer: -this.steer };
      case 'brake':
        return { ...base, brake: 1 };
    }
  }

  private pickMode(tick: number): void {
    const roll = this.rng.next();
    this.mode = roll < 0.4 ? 'cruise' : roll < 0.75 ? 'turn' : roll < 0.85 ? 'drift' : roll < 0.95 ? 'brake' : 'reverse';
    if (this.mode === 'brake') this.mode = 'cruise';
    this.steer = this.rng.range(-1, 1);
    this.until = tick + this.rng.int(40, 200);
    // Rarely hop out so the on-foot path gets exercised too.
    if (this.rng.chance(0.004)) this.mode = 'brake';
  }

  /** If the car has barely moved for 4 s, reverse out; track the longest such stall. */
  private trackStuck(tick: number): void {
    const p = this.sim.state.player.pos;
    if (tick - this.anchor.tick >= 240) {
      const moved = dist(p, this.anchor);
      this.anchor = { x: p.x, z: p.z, tick };
      if (moved < 2) {
        this.mode = 'reverse';
        this.steer = this.rng.chance(0.5) ? 1 : -1;
        this.until = tick + 90;
        if (this.stuckSince < 0) this.stuckSince = tick - 240;
      } else if (this.stuckSince >= 0) {
        this.longestStuck = Math.max(this.longestStuck, (tick - this.stuckSince) / 60);
        this.stuckSince = -1;
      }
    }
  }
}

function runSeed(seed: number): BotRun & { distance: number; longestStuck: number } {
  const sim = createSim(seed);
  const counts = countEvents(sim);
  const rng = new Rng(seed * 7919);
  const driver = new RandomDriver(sim, rng, new Autopilot(sim, { avoidPolice: false }));
  const start = performance.now();
  for (let i = 0; i < TICKS; i++) {
    sim.step(driver.next());
    if (i % 5 === 0) assertSane(sim, `random seed ${seed} tick ${i}`);
  }
  return { name: `random#${seed}`, ticks: TICKS, elapsedMs: performance.now() - start, counts, distance: sim.state.stats.distance, longestStuck: driver.longestStuck };
}

describe('random driver bot', () => {
  it.each(SEEDS)('seed %i: no NaN, stays in bounds, keeps moving, entity counts bounded', (seed) => {
    const run = runSeed(seed);
    report(summarize(run), `distance=${Math.round(run.distance)}m longestStall=${run.longestStuck.toFixed(1)}s`);
    expect(run.distance).toBeGreaterThan(400);
    expect(run.longestStuck).toBeLessThan(25);
  }, 600_000);
});
