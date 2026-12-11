/** Gig runtime: offers on the contract board, step tracking, rules, bonuses and payout. */
import { addCash } from './cash';
import type { SimContext } from './context';
import type { HeatTracker } from './heat';
import { dist } from './math';
import type { ActiveGig, GigSpec, Vec2, WorldMap } from './types';

export const MAX_OFFERS = 4;
/** Radius for "ix:N" targets (landmarks use their own radius). */
const INTERSECTION_RADIUS = 14;
/** After the last step, how long the player has to finish the extra conditions (smash quota, shaking the cops). */
export const EXTRA_GOAL_GRACE = 150;
/** How long a finished or failed gig stays visible in state.gig for the UI. */
const RESULT_LINGER = 4;
const NO_DAMAGE_LIMIT = 0.25;

/** Resolve a gig target ("landmark id" or "ix:N") to a position, or null when it does not exist. */
export function resolveGigTarget(world: WorldMap, at: string): Vec2 | null {
  const ix = /^ix:(\d+)$/.exec(at);
  if (ix) return world.intersections[Number(ix[1])] ?? null;
  return world.landmarks.find((l) => l.id === at)?.pos ?? null;
}

function targetRadius(world: WorldMap, at: string): number {
  return world.landmarks.find((l) => l.id === at)?.radius ?? INTERSECTION_RADIUS;
}

export class GigSystem {
  /** Damage the player's vehicle took while this gig has been running. */
  private damageTaken = 0;
  private trackedCar = -1;
  private trackedDamage = 0;
  private lingerFor = 0;

  constructor(
    private readonly ctx: SimContext,
    private readonly heat: HeatTracker,
  ) {
    ctx.events.on('prop_smashed', (e) => {
      const gig = ctx.state.gig;
      if (gig?.status === 'active' && gig.spec.rules.smashTarget?.kind === e.prop) gig.smashed++;
    });
    ctx.events.on('chase_ended', (e) => {
      if (e.outcome === 'busted') this.fail('busted by the police');
    });
  }

  /** Put a gig on the board. Invalid gigs (no steps, unknown targets) and duplicates are ignored; the oldest offer drops off when full. */
  addOffer(spec: GigSpec): void {
    const { state } = this.ctx;
    if (!this.isPlayable(spec)) return;
    if (state.offers.some((o) => o.id === spec.id) || state.gig?.spec.id === spec.id) return;
    state.offers.push(spec);
    while (state.offers.length > MAX_OFFERS) state.offers.shift();
  }

  /** Accept an offer. Returns false if the id is unknown, the gig is invalid, or another gig is running. */
  start(id: string): boolean {
    const { state, events } = this.ctx;
    if (state.gig?.status === 'active') return false;
    const spec = state.offers.find((o) => o.id === id);
    if (!spec || !this.isPlayable(spec)) return false;
    state.offers = state.offers.filter((o) => o.id !== id);
    const car = this.ctx.playerVehicle();
    state.gig = { spec, stepIndex: 0, stepTime: 0, totalTime: 0, damageAtStart: car?.damage ?? 0, smashed: 0, status: 'active', phase: 'steps', extraTime: 0 };
    this.damageTaken = 0;
    this.trackedCar = car?.id ?? -1;
    this.trackedDamage = car?.damage ?? 0;
    this.lingerFor = 0;
    events.emit({ type: 'gig_started', t: state.time, gigId: spec.id, title: spec.title, giver: spec.giver });
    if (spec.rules.loseHeatFrom !== undefined) this.heat.set(spec.rules.loseHeatFrom, 'getaway gig');
    return true;
  }

  /** Give up the running gig (counts as a failure). */
  abandon(): void {
    this.fail('abandoned');
  }

  update(dt: number): void {
    const gig = this.ctx.state.gig;
    if (!gig) return;
    if (gig.status !== 'active') {
      this.lingerFor -= dt;
      if (this.lingerFor <= 0) this.ctx.state.gig = null;
      return;
    }
    gig.totalTime += dt;
    gig.stepTime += dt;
    this.trackDamage();
    if (gig.spec.rules.maxHeat !== undefined && this.heat.stars > gig.spec.rules.maxHeat) {
      this.fail('too much heat');
      return;
    }
    this.advanceStep(gig);
    if (gig.status !== 'active') return;
    const step = gig.spec.steps[gig.stepIndex];
    if (step) {
      if (step.timeLimit > 0 && gig.stepTime > step.timeLimit) this.fail('ran out of time');
    } else {
      gig.phase = 'extra';
      gig.extraTime = Math.max(0, EXTRA_GOAL_GRACE - gig.stepTime);
      if (this.extraGoalsMet(gig)) this.complete(gig);
      else if (gig.stepTime > EXTRA_GOAL_GRACE) this.fail('ran out of time');
    }
  }

  private isPlayable(spec: GigSpec): boolean {
    const world = this.ctx.state.world;
    return spec.steps.length > 0 && spec.steps.every((s) => resolveGigTarget(world, s.at) !== null);
  }

  private advanceStep(gig: ActiveGig): void {
    const { state, events } = this.ctx;
    const step = gig.spec.steps[gig.stepIndex];
    if (!step) return;
    const target = resolveGigTarget(state.world, step.at)!;
    if (dist(state.player.pos, target) > targetRadius(state.world, step.at)) return;
    gig.stepIndex++;
    gig.stepTime = 0;
    // gig_step announces the NEW current step (1-based), so it is only emitted while a next step exists.
    const next = gig.spec.steps[gig.stepIndex];
    if (next) events.emit({ type: 'gig_step', t: state.time, gigId: gig.spec.id, step: gig.stepIndex + 1, of: gig.spec.steps.length, label: next.label });
  }

  private extraGoalsMet(gig: ActiveGig): boolean {
    const { smashTarget, loseHeatFrom } = gig.spec.rules;
    if (smashTarget && gig.smashed < smashTarget.count) return false;
    if (loseHeatFrom !== undefined && this.ctx.state.player.heat > 0) return false;
    return true;
  }

  private trackDamage(): void {
    const car = this.ctx.playerVehicle();
    if (!car) return;
    if (car.id !== this.trackedCar) {
      this.trackedCar = car.id;
      this.trackedDamage = car.damage;
    }
    if (car.damage > this.trackedDamage) this.damageTaken += car.damage - this.trackedDamage;
    this.trackedDamage = car.damage;
  }

  private complete(gig: ActiveGig): void {
    const { state, events } = this.ctx;
    const { payout, rules, steps } = gig.spec;
    const limit = steps.reduce((sum, s) => sum + s.timeLimit, 0);
    let bonus = 0;
    if (limit > 0 && gig.totalTime < limit * 0.6) bonus += Math.round(payout * 0.2);
    if (rules.noDamage && this.damageTaken <= NO_DAMAGE_LIMIT) bonus += Math.round(payout * 0.25);
    gig.status = 'done';
    this.lingerFor = RESULT_LINGER;
    state.stats.gigsDone++;
    events.emit({ type: 'gig_completed', t: state.time, gigId: gig.spec.id, title: gig.spec.title, payout, bonus, time: gig.totalTime });
    addCash(this.ctx, payout + bonus, `gig: ${gig.spec.title}`);
  }

  private fail(reason: string): void {
    const { state, events } = this.ctx;
    const gig = state.gig;
    if (!gig || gig.status !== 'active') return;
    gig.status = 'failed';
    this.lingerFor = RESULT_LINGER;
    events.emit({ type: 'gig_failed', t: state.time, gigId: gig.spec.id, title: gig.spec.title, reason });
  }
}
