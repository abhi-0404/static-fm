/**
 * GigDirector: keeps the contract board stocked. Asks the AIRouter for gigs (AI or template, already validated),
 * varies the types, scales difficulty with gigs completed, and hands them to the sim as offers.
 */
import type { AIRouter } from '../ai/router';
import { GIG_TYPES, type GigRequest, type GigWorldInfo } from '../ai/types';
import { Rng, hashString } from '../core/rng';
import { NPC_CHARACTERS } from '../npc/characters';
import type { GigSpec, SimApi } from '../sim/types';

const BOARD_SIZE = 3;
const CHECK_EVERY_S = 1.5;
const MAX_PAYOUT = 5000;

export interface GigDirectorOptions {
  /** The player's fame tier on STATIC FM (0-4). Higher tiers ask the generators for harder, better paying gigs. */
  fameTier?: () => number;
}

export interface GigOptions {
  /** Multiplies the generated payout (tip-offs and favours). */
  payoutMultiplier?: number;
}

export class GigDirector {
  private readonly rng: Rng;
  private readonly offEvents: () => void;
  private timer = 0;
  private inflight = false;
  private nextStartMultiplier = 1;

  constructor(private readonly sim: SimApi, private readonly ai: AIRouter, private readonly opts: GigDirectorOptions = {}) {
    this.rng = new Rng(hashString(`gigs:${sim.state.world.seed}`));
    this.offEvents = sim.events.on('gig_started', () => this.applyStartBonus());
  }

  /** Call every frame; refills the board when it has fewer than three offers. */
  update(dt: number): void {
    this.timer -= dt;
    if (this.timer > 0 || this.inflight || this.sim.state.offers.length >= BOARD_SIZE) return;
    this.timer = CHECK_EVERY_S;
    void this.fill();
  }

  /**
   * Add one gig to the board right now, optionally from a named giver (an NPC offering work).
   * Never rejects: the router always has an answer.
   */
  async requestGig(giver?: string, opts: GigOptions = {}): Promise<void> {
    const spec = await this.ai.gig(this.buildRequest(giver, this.pickType()));
    this.sim.addOffer(this.withMultiplier(spec, opts.payoutMultiplier ?? 1));
  }

  /** The next gig the player starts pays more (NPC discount). Does not stack above x1.2. */
  boostNextPayout(multiplier: number): void {
    this.nextStartMultiplier = Math.min(1.2, Math.max(this.nextStartMultiplier, multiplier));
  }

  dispose(): void {
    this.offEvents();
  }

  private async fill(): Promise<void> {
    this.inflight = true;
    try {
      await this.requestGig();
    } finally {
      this.inflight = false;
      this.timer = 0.3;
    }
  }

  /** A type the board does not have yet, so the three offers feel different. */
  private pickType(): (typeof GIG_TYPES)[number] {
    const onBoard = new Set(this.sim.state.offers.map((o) => o.type));
    const missing = GIG_TYPES.filter((t) => !onBoard.has(t));
    return this.rng.pick(missing.length > 0 ? missing : GIG_TYPES);
  }

  private buildRequest(giver: string | undefined, type: GigRequest['type']): GigRequest {
    const s = this.sim.state;
    const givers: GigWorldInfo['givers'] = NPC_CHARACTERS.map((c) => ({ name: c.persona.name, style: c.persona.style }));
    const chosen = giver ? [givers.find((g) => g.name === giver) ?? { name: giver, style: 'a mysterious stranger' }] : givers;
    const world: GigWorldInfo = {
      landmarks: s.world.landmarks.map((l) => ({ id: l.id, name: l.name, blurb: l.blurb, zone: l.zone })),
      givers: chosen,
      playerHeat: s.player.heat,
      playerCash: s.player.cash,
      gigsDone: s.stats.gigsDone,
      intersectionCount: s.world.intersections.length,
      fameTier: this.currentFameTier(),
    };
    return { world, type, seed: this.rng.int(1, 0x7fffffff) };
  }

  private currentFameTier(): number {
    const tier = this.opts.fameTier?.() ?? 0;
    return Number.isFinite(tier) ? Math.max(0, Math.min(4, Math.floor(tier))) : 0;
  }

  private withMultiplier(spec: GigSpec, multiplier: number): GigSpec {
    if (multiplier === 1) return spec;
    return { ...spec, payout: Math.min(MAX_PAYOUT, Math.round((spec.payout * multiplier) / 10) * 10) };
  }

  /** Apply a pending discount to the gig that just started. */
  private applyStartBonus(): void {
    const gig = this.sim.state.gig;
    if (this.nextStartMultiplier <= 1 || !gig) return;
    gig.spec = this.withMultiplier(gig.spec, this.nextStartMultiplier);
    this.nextStartMultiplier = 1;
  }
}
