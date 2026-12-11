/**
 * Fame: how notorious the player is on STATIC FM. Pure logic, no DOM, no sim.
 *
 * Every segment that goes on air AND is about the player (it carries beats from real events, so not the intro,
 * fillers, tier-up shout-outs or the sign-off) earns fame scaled by the segment's salience. Quiet moments earn a
 * little, a bust or a big gig earns a lot. Tiers unlock harder, better paying gigs and trigger an urgent DJ reaction.
 */

export interface FameTier {
  tier: number;
  name: string;
  /** Fame points needed to reach this tier. */
  at: number;
}

export const FAME_TIERS: readonly FameTier[] = [
  { tier: 0, name: 'Who?', at: 0 },
  { tier: 1, name: 'Local Rumour', at: 15 },
  { tier: 2, name: 'Caller Favourite', at: 60 },
  { tier: 3, name: 'Front Page', at: 140 },
  { tier: 4, name: 'Port Halcyon Legend', at: 280 },
];

export const MAX_FAME_TIER = FAME_TIERS.length - 1;

/** What the station tells us about a segment as it goes on air. */
export interface AiredSegmentInfo {
  /** Salience (0-10) of the segment's top beat; 0 for fillers. */
  salience: number;
  /** True when the segment has beats from real events (not a filler, the intro, a tier-up or the sign-off). */
  about: boolean;
}

export interface FameSnapshot {
  points: number;
  tier: number;
  tierName: string;
  /** 0..1 progress through the current tier (1 at the top tier). */
  progress: number;
  /** Points needed for the next tier, or null at the top. */
  nextAt: number | null;
}

/** Fame earned by one aired segment: grows with the square of salience, so big moments dominate. 0 when not about the player. */
export function fameForSegment(info: AiredSegmentInfo): number {
  if (!info.about || !(info.salience > 0)) return 0;
  const s = Math.min(10, info.salience);
  return Math.max(1, Math.round((s * s) / 4));
}

/** Tier (0-4) for a point total. */
export function tierForPoints(points: number): number {
  let tier = 0;
  for (const t of FAME_TIERS) if (points >= t.at) tier = t.tier;
  return tier;
}

export function tierName(tier: number): string {
  return FAME_TIERS[Math.max(0, Math.min(MAX_FAME_TIER, Math.floor(tier)))]!.name;
}

type TierListener = (s: FameSnapshot) => void;

export class FameTracker {
  private points = 0;
  private readonly listeners = new Set<TierListener>();

  /** Record an aired segment. Returns the fame it earned (0 for fillers). Never throws. */
  record(info: AiredSegmentInfo): number {
    const gained = fameForSegment(info);
    if (gained > 0) this.add(gained);
    return gained;
  }

  /** Add fame directly (tests and debug). Fires the tier-up listeners once when one or more tiers are crossed. */
  add(points: number): void {
    if (!Number.isFinite(points) || points <= 0) return;
    const before = tierForPoints(this.points);
    this.points += points;
    const after = tierForPoints(this.points);
    if (after > before) {
      const snap = this.snapshot();
      for (const l of this.listeners) {
        try {
          l(snap);
        } catch (err) {
          console.error('[Fame] listener failed', err);
        }
      }
    }
  }

  get tier(): number {
    return tierForPoints(this.points);
  }

  snapshot(): FameSnapshot {
    const tier = this.tier;
    const cur = FAME_TIERS[tier]!;
    const next = FAME_TIERS[tier + 1];
    return {
      points: this.points,
      tier,
      tierName: cur.name,
      progress: next ? Math.min(1, (this.points - cur.at) / (next.at - cur.at)) : 1,
      nextAt: next ? next.at : null,
    };
  }

  /** Subscribe to tier-ups. The snapshot is the NEW state; a jump over several tiers fires once. */
  onTierUp(cb: TierListener): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
}
