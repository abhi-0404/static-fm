/**
 * AI contracts shared by the game client, the local mock server and the Cloudflare Worker.
 * Every AI answer is validated with these Zod schemas before the game uses it; anything invalid
 * falls back to the template tier, so a bad model reply can never break gameplay.
 */
import { z } from 'zod';

export type TierId = 'remote' | 'browser' | 'template';

// ---------- Radio ----------

export const SEGMENT_KINDS = ['dj', 'caller', 'news', 'ad', 'traffic'] as const;
export type SegmentKind = (typeof SEGMENT_KINDS)[number];

export const BEAT_KINDS = [
  'busted', 'escaped', 'crash_cop', 'crash_car', 'crash_building', 'crash_wall', 'big_air', 'props',
  'near_miss', 'speeding', 'car_stolen', 'landmark', 'district', 'gig_done', 'gig_failed', 'gig_started',
  'heat_up', 'idle', 'intro', 'respray', 'fame_up', 'recap',
] as const;
export type BeatKind = (typeof BEAT_KINDS)[number];

/** Structured twin of a beat string. Lets the template tier fill slots; the LLM tiers only read the text. */
export interface BeatData {
  kind: BeatKind;
  street?: string;
  district?: string;
  /** Landmark name. */
  place?: string;
  count?: number;
  kmh?: number;
  /** Singular prop or target name, e.g. "hydrant", "fruit stand". */
  thing?: string;
  amount?: number;
  seconds?: number;
  heat?: number;
  model?: string;
  color?: string;
  title?: string;
  /** Running tally of this thing on this street tonight ("the third hydrant on Gullwing Ave"). */
  nth?: number;
}

/** What the sign-off monologue may talk about: the night in numbers plus its top moments (already phrased as facts). */
export interface RecapFacts {
  gigsDone: number;
  /** Dollars earned over the night. */
  cashEarned: number;
  topSpeedKmh: number;
  /** Longest single jump, seconds. */
  longestAirS: number;
  propsSmashed: number;
  chasesEscaped: number;
  busts: number;
  /** Fame tier reached, 0-4, and its display name ("Front Page"). */
  fameTier: number;
  fameTierName: string;
  /** The night's biggest moments, highest salience first, phrased as short facts. */
  highlights: string[];
}

/** A compact, factual summary of what the player did. The model may only use these facts. */
export interface RadioFacts {
  /** Most important recent beats, highest salience first, already phrased as short facts. */
  beats: string[];
  /** Older notable beats for callbacks ("earlier tonight..."). */
  callbacks: string[];
  /** Optional structured data aligned by index with `beats` (used by the template tier). */
  beatData?: BeatData[];
  heat: number;
  cash: number;
  district: string;
  street: string;
  timeOfDay: string;
  /** Running nickname the station uses for the player (stays stable across a session). */
  playerAlias: string;
  /** Last few lines aired, so the model avoids repeating itself. */
  recentLines: string[];
  /** Present only on the closing monologue request (a "dj" segment whose first beat is "recap"). */
  recap?: RecapFacts;
}

export interface RadioRequest {
  kind: SegmentKind;
  facts: RadioFacts;
  seed: number;
}

export const RadioLineSchema = z.object({
  speaker: z.string().min(1).max(40),
  /** Kokoro / speechSynthesis voice hint: 'host' | 'caller' | 'news' | 'ad'. */
  voice: z.enum(['host', 'caller', 'news', 'ad']),
  text: z.string().min(2).max(260),
});

export const RadioSegmentSchema = z.object({
  kind: z.enum(SEGMENT_KINDS),
  lines: z.array(RadioLineSchema).min(1).max(4),
});

export type RadioLine = z.infer<typeof RadioLineSchema>;
export type RadioSegment = z.infer<typeof RadioSegmentSchema> & { source: TierId };

// ---------- Gigs ----------

export const GIG_TYPES = ['delivery', 'pickup', 'getaway', 'smash', 'tour', 'race'] as const;
export const PROP_KINDS = ['hydrant', 'mailbox', 'bench', 'fruit_stand', 'cone', 'trash_can', 'lamp'] as const;

export const GigStepSchema = z.object({
  label: z.string().min(2).max(60),
  at: z.string().min(1).max(40),
  timeLimit: z.number().min(0).max(300),
});

export const GigSpecSchema = z.object({
  id: z.string().min(1).max(40),
  type: z.enum(GIG_TYPES),
  title: z.string().min(2).max(48),
  giver: z.string().min(2).max(32),
  brief: z.string().min(10).max(280),
  steps: z.array(GigStepSchema).min(1).max(6),
  payout: z.number().int().min(50).max(5000),
  rules: z.object({
    maxHeat: z.number().min(1).max(5).optional(),
    noDamage: z.boolean().optional(),
    smashTarget: z.object({ kind: z.enum(PROP_KINDS), count: z.number().int().min(1).max(12) }).optional(),
    loseHeatFrom: z.number().min(1).max(5).optional(),
  }),
  source: z.string(),
});

/** What the generator is allowed to reference. Sent to the model so it cannot invent places. */
export interface GigWorldInfo {
  landmarks: { id: string; name: string; blurb: string; zone: string }[];
  givers: { name: string; style: string }[];
  playerHeat: number;
  playerCash: number;
  gigsDone: number;
  /** Number of road intersections, so "ix:N" targets can be range-checked. Absent means no ix targets. */
  intersectionCount?: number;
  /** The player's fame tier on STATIC FM, 0-4. Higher tiers get harder, better paying gigs. Absent means 0. */
  fameTier?: number;
}

export interface GigRequest {
  world: GigWorldInfo;
  /** Desired type, or undefined to let the generator choose. */
  type?: (typeof GIG_TYPES)[number];
  seed: number;
}

// ---------- NPC chat ----------

export interface NpcMemoryFact {
  t: number;
  text: string;
}

export interface NpcRequest {
  npcId: string;
  persona: { name: string; role: string; style: string; secret: string; goal: string };
  memory: NpcMemoryFact[];
  /** What the player said (free text, trimmed to 200 chars) or a quick-reply id. */
  playerSays: string;
  context: { heat: number; cash: number; gigsDone: number; district: string; recentBeats: string[] };
  seed: number;
}

export const NPC_ACTIONS = ['none', 'offer_gig', 'discount', 'tip_off', 'refuse', 'lower_heat'] as const;

export const NpcReplySchema = z.object({
  text: z.string().min(1).max(300),
  mood: z.enum(['friendly', 'neutral', 'annoyed', 'scared', 'amused']),
  /** A game verb the NPC can take; the game decides if it is allowed. */
  action: z.enum(NPC_ACTIONS),
  /** A short fact to remember about this exchange (stored in NPC memory). */
  remember: z.string().max(120).optional(),
});

export type NpcReply = z.infer<typeof NpcReplySchema> & { source: TierId };

// ---------- Provider ----------

export interface AIProvider {
  readonly tier: TierId;
  /** Cheap check: can this tier be tried right now (budget, model loaded, online)? */
  available(): boolean;
  radio(req: RadioRequest, signal: AbortSignal): Promise<unknown>;
  gig(req: GigRequest, signal: AbortSignal): Promise<unknown>;
  npc(req: NpcRequest, signal: AbortSignal): Promise<unknown>;
}

/** Live stats for the debug overlay and the demo ("which tier answered?"). */
export interface AIStats {
  calls: Record<TierId, number>;
  failures: Record<TierId, number>;
  lastTier: TierId | null;
  lastLatencyMs: number;
  lastError: string | null;
  budgetSpent: boolean;
}
