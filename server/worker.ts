/**
 * STATIC FM AI proxy (Cloudflare Worker, module syntax).
 *
 *   POST /api/radio | /api/gig | /api/npc   JSON request in, validated JSON out
 *   GET  /api/health                        liveness + model list (no secrets)
 *
 * The client sends structured facts only; this server owns the prompts, clamps tokens, caches answers,
 * enforces a global daily cap plus per-session and per-IP limits, and validates every model answer
 * with the same schemas the game uses, so a bad answer is never cached or returned.
 */
import { buildGigPrompt, buildNpcPrompt, buildRadioPrompt } from '../src/ai/prompts';
import { validateGig, validateNpc, validateRadio, type Checked } from '../src/ai/validate';
import { cacheGet, cacheKeyText, cachePut, sha256Hex } from './cache';
import type { Env, ExecutionContext } from './env';
import { parseModels, runWithFallback, type ModelOutcome } from './models';
import { corsOriginFor, parseRequestBody, routeOf, sanitizeSessionId, type ParsedRequest } from './validate';

export { BudgetCounter } from './budgetCounter';

function respond(body: unknown, status: number, cors: string | null, extra: Record<string, string> = {}): Response {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra };
  if (cors) {
    headers['access-control-allow-origin'] = cors;
    headers['access-control-allow-headers'] = 'content-type, x-session-id';
    headers['access-control-allow-methods'] = 'GET, POST, OPTIONS';
    headers['access-control-max-age'] = '86400';
    headers.vary = 'origin';
  }
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}

/** Ask the budget Durable Object whether one more model call is allowed. */
async function consumeBudget(env: Env, session: string, ip: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const stub = env.BUDGET.get(env.BUDGET.idFromName('global'));
  const res = await stub.fetch('https://budget/consume', { method: 'POST', body: JSON.stringify({ session, ip }) });
  return (await res.json()) as { ok: true } | { ok: false; error: string };
}

function generate(env: Env, parsed: ParsedRequest, uniqueId: string): Promise<ModelOutcome<unknown>> {
  switch (parsed.route) {
    case 'radio':
      return runWithFallback(env, buildRadioPrompt(parsed.req), (raw): Checked<unknown> => validateRadio(raw, parsed.req, 'remote'));
    case 'gig':
      return runWithFallback(env, buildGigPrompt(parsed.req), (raw): Checked<unknown> => validateGig(raw, parsed.req, 'remote', uniqueId));
    case 'npc':
      return runWithFallback(env, buildNpcPrompt(parsed.req), (raw): Checked<unknown> => validateNpc(raw, 'remote'));
  }
}

/** Handle one request. Exported for tests; the default export wires it to the Workers runtime. */
export async function handleRequest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const cors = corsOriginFor(request.headers.get('origin'), env.ALLOWED_ORIGIN);
  if (cors === null) return respond({ error: 'origin_not_allowed' }, 403, null);

  if (request.method === 'OPTIONS') return respond({}, 204, cors);
  if (request.method === 'GET' && url.pathname === '/api/health') {
    return respond({ ok: true, models: parseModels(env.MODELS) }, 200, cors);
  }
  const route = routeOf(url.pathname);
  if (!route) return respond({ error: 'not_found' }, 404, cors);
  if (request.method !== 'POST') return respond({ error: 'method_not_allowed' }, 405, cors);

  const parsed = parseRequestBody(route, await request.text());
  if (!parsed.ok) return respond({ error: parsed.error }, parsed.status, cors);

  const key = await sha256Hex(cacheKeyText(parsed.value));
  const cached = await cacheGet(env, key);
  if (cached) return new Response(cached, { headers: { 'content-type': 'application/json', 'x-cache': 'hit', ...(cors ? { 'access-control-allow-origin': cors, vary: 'origin' } : {}) } });

  const session = sanitizeSessionId(request.headers.get('x-session-id'));
  const ip = (await sha256Hex(request.headers.get('cf-connecting-ip') ?? 'unknown')).slice(0, 16);
  const budget = await consumeBudget(env, session, ip);
  if (!budget.ok) return respond({ error: budget.error }, 429, cors);

  const outcome = await generate(env, parsed.value, `srv-${key.slice(0, 10)}`);
  if (!outcome.ok) {
    if (outcome.error === 'budget_spent') {
      ctx.waitUntil(env.BUDGET.get(env.BUDGET.idFromName('global')).fetch('https://budget/spent', { method: 'POST' }));
      return respond({ error: 'budget_spent' }, 429, cors);
    }
    return respond({ error: 'ai_unavailable' }, 502, cors);
  }
  const body = JSON.stringify(outcome.value);
  ctx.waitUntil(cachePut(env, key, body));
  return new Response(body, { headers: { 'content-type': 'application/json', 'x-cache': 'miss', ...(cors ? { 'access-control-allow-origin': cors, vary: 'origin' } : {}) } });
}

export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext): Promise<Response> => handleRequest(request, env, ctx),
};
