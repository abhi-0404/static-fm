/**
 * Validation of AI output: schema (Zod), semantic checks (gigs must point at real places) and a content filter.
 * Shared by the router (client) and the Worker (so bad answers are never cached). No DOM, no Vite.
 */
import type { GigSpec } from '../sim/types';
import { isFameUpRequest, isRecapRequest } from './prompts';
import {
  GigSpecSchema,
  NpcReplySchema,
  RadioSegmentSchema,
  type GigRequest,
  type GigWorldInfo,
  type NpcReply,
  type RadioRequest,
  type RadioSegment,
  type TierId,
} from './types';

export type Checked<T> = { ok: true; value: T } | { ok: false; reason: string };

const fail = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

/** Minimal blocklist: crude profanity stems and names the game must never mention (originality rule). */
const BLOCKED = /\b(fuck\w*|shit\w*|bitch\w*|cunt|nigg\w*|fagg?ot\w*|retard\w*|rape\w*|nazi\w*|gta|grand theft|rockstar|vice city|los santos|liberty city|openai|chatgpt|anthropic)\b/i;
const DASHES = /[\u2013\u2014]/g;

/** True when the text passes the content filter. */
export function isCleanText(text: string): boolean {
  return !BLOCKED.test(text);
}

/** Replace the long dashes models love with a hyphen (house style: no em or en dashes). */
export function normalizeText(text: string): string {
  return text.replace(DASHES, ' - ').replace(/\s{2,}/g, ' ').trim();
}

function withSource(raw: unknown, tier: TierId): unknown {
  return typeof raw === 'object' && raw !== null ? { ...(raw as object), source: tier } : raw;
}

/** Normalise strings inside a parsed object (dashes) before schema validation. */
function normalizeDeep(value: unknown): unknown {
  if (typeof value === 'string') return normalizeText(value);
  if (Array.isArray(value)) return value.map(normalizeDeep);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalizeDeep(v)]));
  }
  return value;
}

export function validateRadio(raw: unknown, req: RadioRequest, tier: TierId): Checked<RadioSegment> {
  const parsed = RadioSegmentSchema.safeParse(normalizeDeep(raw));
  if (!parsed.success) return fail(`radio schema: ${parsed.error.issues[0]?.message ?? 'invalid'}`);
  if (parsed.data.kind !== req.kind) return fail(`radio kind mismatch: wanted ${req.kind}`);
  for (const l of parsed.data.lines) if (!isCleanText(l.text) || !isCleanText(l.speaker)) return fail('radio content filter');
  // The closing monologue is a 2-4 line speech, a tier-up announcement a short 1-3 line shout-out.
  if (isRecapRequest(req) && parsed.data.lines.length < 2) return fail('recap needs 2 to 4 lines');
  if (isFameUpRequest(req) && parsed.data.lines.length > 3) return fail('fame_up needs 1 to 3 lines');
  return { ok: true, value: { ...parsed.data, source: tier } };
}

export function validateNpc(raw: unknown, tier: TierId): Checked<NpcReply> {
  const parsed = NpcReplySchema.safeParse(normalizeDeep(raw));
  if (!parsed.success) return fail(`npc schema: ${parsed.error.issues[0]?.message ?? 'invalid'}`);
  if (!isCleanText(parsed.data.text) || !isCleanText(parsed.data.remember ?? '')) return fail('npc content filter');
  return { ok: true, value: { ...parsed.data, source: tier } };
}

/** True when `at` is a landmark id of the world, or "ix:N" with N inside the intersection count. */
export function isKnownTarget(at: string, world: GigWorldInfo): boolean {
  if (world.landmarks.some((l) => l.id === at)) return true;
  const m = /^ix:(\d{1,5})$/.exec(at);
  return m !== null && world.intersectionCount !== undefined && Number(m[1]) < world.intersectionCount;
}

/**
 * Schema + semantic check of a generated gig. Repairs what is safe to repair (unknown giver, missing
 * loseHeatFrom on a getaway) and rejects what is not (unknown places, smash gig without a target).
 */
export function validateGig(raw: unknown, req: GigRequest, tier: TierId, uniqueId: string): Checked<GigSpec> {
  const parsed = GigSpecSchema.safeParse(normalizeDeep(withSource(raw, tier)));
  if (!parsed.success) return fail(`gig schema: ${parsed.error.issues[0]?.message ?? 'invalid'}`);
  const spec = parsed.data;
  for (const s of spec.steps) if (!isKnownTarget(s.at, req.world)) return fail(`gig step targets unknown place "${s.at}"`);
  const texts = [spec.title, spec.brief, spec.giver, ...spec.steps.map((s) => s.label)];
  if (texts.some((t) => !isCleanText(t))) return fail('gig content filter');
  if (spec.type === 'smash' && !spec.rules.smashTarget) return fail('smash gig without smashTarget');
  const rules = { ...spec.rules };
  if (spec.type === 'getaway' && rules.loseHeatFrom === undefined) rules.loseHeatFrom = 2;
  if (spec.type !== 'smash') delete rules.smashTarget;
  // Fame gates pay: a famous player is never offered a rookie rate, whatever the model wrote.
  const fameTier = Math.max(0, Math.min(4, Math.floor(req.world.fameTier ?? 0)));
  const payout = Math.min(5000, Math.max(spec.payout, 100 + 60 * fameTier));
  const knownGiver = req.world.givers.some((g) => g.name === spec.giver);
  const giver = knownGiver || req.world.givers.length === 0 ? spec.giver : req.world.givers[0]!.name;
  return { ok: true, value: { ...spec, id: uniqueId, giver, rules, payout, source: tier } };
}
