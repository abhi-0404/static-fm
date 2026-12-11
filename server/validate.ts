/**
 * Request validation for the Worker. Pure functions (no Cloudflare APIs) so they run in unit tests.
 * Everything a client sends is bounded in size and type; the server owns the prompts and the personas.
 */
import { z } from 'zod';
import { characterById } from '../src/npc/personas';
import { BEAT_KINDS, GIG_TYPES, SEGMENT_KINDS, type GigRequest, type NpcRequest, type RadioRequest } from '../src/ai/types';

export const MAX_BODY_BYTES = 16 * 1024;

const short = (n: number) => z.string().max(n);
const finite = z.number().finite();

const BeatDataSchema = z.object({
  kind: z.enum(BEAT_KINDS),
  street: short(60).optional(),
  district: short(60).optional(),
  place: short(80).optional(),
  count: z.number().int().min(0).max(999).optional(),
  kmh: finite.min(0).max(1000).optional(),
  thing: short(40).optional(),
  amount: finite.min(0).max(1e7).optional(),
  seconds: finite.min(0).max(3600).optional(),
  heat: finite.min(0).max(5).optional(),
  model: short(60).optional(),
  color: short(30).optional(),
  title: short(80).optional(),
  nth: z.number().int().min(0).max(999).optional(),
});

export const RadioRequestSchema = z.object({
  kind: z.enum(SEGMENT_KINDS),
  facts: z.object({
    beats: z.array(short(240)).max(6),
    callbacks: z.array(short(240)).max(6),
    beatData: z.array(BeatDataSchema).max(6).optional(),
    heat: finite.min(0).max(5),
    cash: finite.min(-1e9).max(1e9),
    district: short(60),
    street: short(60),
    timeOfDay: short(30),
    playerAlias: short(60),
    recentLines: z.array(short(280)).max(8),
    recap: z
      .object({
        gigsDone: z.number().int().min(0).max(10000),
        cashEarned: finite.min(0).max(1e9),
        topSpeedKmh: finite.min(0).max(2000),
        longestAirS: finite.min(0).max(600),
        propsSmashed: z.number().int().min(0).max(100000),
        chasesEscaped: z.number().int().min(0).max(10000),
        busts: z.number().int().min(0).max(10000),
        fameTier: z.number().int().min(0).max(4),
        fameTierName: short(40),
        highlights: z.array(short(240)).max(6),
      })
      .optional(),
  }),
  seed: z.number().int().min(0).max(0xffffffff),
});

export const GigRequestSchema = z.object({
  world: z.object({
    landmarks: z.array(z.object({ id: short(40).min(1), name: short(60), blurb: short(200), zone: short(20) })).min(1).max(24),
    givers: z.array(z.object({ name: short(32), style: short(300) })).max(8),
    playerHeat: finite.min(0).max(5),
    playerCash: finite.min(-1e9).max(1e9),
    gigsDone: z.number().int().min(0).max(10000),
    intersectionCount: z.number().int().min(0).max(5000).optional(),
    fameTier: z.number().int().min(0).max(4).optional(),
  }),
  type: z.enum(GIG_TYPES).optional(),
  seed: z.number().int().min(0).max(0xffffffff),
});

/** There is deliberately no `persona` here: a client may still send one, zod strips it, and the server looks it up by npcId. */
export const NpcRequestSchema = z.object({
  npcId: short(40).min(1),
  memory: z.array(z.object({ t: finite, text: short(160) })).max(12),
  playerSays: short(200),
  context: z.object({
    heat: finite.min(0).max(5),
    cash: finite.min(-1e9).max(1e9),
    gigsDone: z.number().int().min(0).max(10000),
    district: short(60),
    recentBeats: z.array(short(240)).max(6),
  }),
  seed: z.number().int().min(0).max(0xffffffff),
});

export type Route = 'radio' | 'gig' | 'npc';
export type ParsedRequest =
  | { route: 'radio'; req: RadioRequest }
  | { route: 'gig'; req: GigRequest }
  | { route: 'npc'; req: NpcRequest };

export type ParseResult = { ok: true; value: ParsedRequest } | { ok: false; status: number; error: string };

/** Map "/api/radio" to a route, or undefined. */
export function routeOf(pathname: string): Route | undefined {
  const m = /^\/api\/(radio|gig|npc)\/?$/.exec(pathname);
  return m ? (m[1] as Route) : undefined;
}

/** Validate a raw request body (already read as text) for a route. */
export function parseRequestBody(route: Route, bodyText: string): ParseResult {
  if (new TextEncoder().encode(bodyText).length > MAX_BODY_BYTES) return { ok: false, status: 413, error: 'body_too_large' };
  let json: unknown;
  try {
    json = JSON.parse(bodyText);
  } catch {
    return { ok: false, status: 400, error: 'invalid_json' };
  }
  switch (route) {
    case 'radio': {
      const r = RadioRequestSchema.safeParse(json);
      return r.success ? { ok: true, value: { route, req: r.data } } : { ok: false, status: 400, error: 'invalid_request' };
    }
    case 'gig': {
      const r = GigRequestSchema.safeParse(json);
      return r.success ? { ok: true, value: { route, req: r.data } } : { ok: false, status: 400, error: 'invalid_request' };
    }
    case 'npc': {
      const r = NpcRequestSchema.safeParse(json);
      if (!r.success) return { ok: false, status: 400, error: 'invalid_request' };
      const known = characterById(r.data.npcId);
      if (!known) return { ok: false, status: 400, error: 'unknown_npc' };
      // The server owns the personas: any "persona" the client sent was stripped by the schema above.
      return { ok: true, value: { route, req: { ...r.data, persona: { ...known.persona } } } };
    }
  }
}

/** Session ids are client generated; keep only a safe, bounded form. */
export function sanitizeSessionId(raw: string | null): string {
  const cleaned = (raw ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  return cleaned.length >= 8 ? cleaned : 'anonymous';
}

/** Parse the ALLOWED_ORIGIN setting: "*" or a comma list of exact origins. */
export function allowedOrigins(setting: string | undefined): string[] {
  return (setting ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}

/**
 * The origin to echo in Access-Control-Allow-Origin, or null when the request must be rejected.
 * A request with no Origin header (curl, scripts) is rejected unless ALLOWED_ORIGIN is "*": the game is a browser
 * client and always sends one, so only an explicitly open deployment serves header-less callers.
 */
export function corsOriginFor(origin: string | null, setting: string | undefined): string | null {
  const list = allowedOrigins(setting);
  if (list.includes('*')) return '*';
  if (!origin) return null;
  return list.includes(origin) ? origin : null;
}
