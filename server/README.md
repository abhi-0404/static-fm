# STATIC FM AI proxy

A small Cloudflare Worker that sits between the game and Workers AI. The browser never holds a key or talks to a model vendor: it sends structured facts, the Worker owns the prompts, validates the model's answer with the same Zod schemas as the game, and enforces spend limits. If anything here fails, the game falls back to its offline template tier and stays fully playable.

## Routes

| Route | Body | Answer |
|---|---|---|
| `POST /api/radio` | `RadioRequest` | `RadioSegment` |
| `POST /api/gig` | `GigRequest` | `GigSpec` |
| `POST /api/npc` | `NpcRequest` | `NpcReply` |
| `GET /api/health` | - | `{ ok, models }` |

Errors: `400` invalid body, `403` origin not allowed, `413` body over 16 KB, `429 {"error":"budget_spent"}` daily cap or Workers AI quota reached (clients stop calling until 00:00 UTC), `429 {"error":"rate_limited"}` per-session or per-IP limit, `502 {"error":"ai_unavailable"}` no model produced a valid answer.

## Run locally without any account

```
pnpm mock-ai                                  # http://localhost:8787
MOCK_FAULTS=rate,malformed,slow pnpm mock-ai  # random failures, to watch the fallbacks work
```

On PowerShell set the variable first: `$env:MOCK_FAULTS='rate,malformed,slow'; pnpm mock-ai`.

Point the game at it with `VITE_AI_URL=http://localhost:8787` in `.env.local`, then `pnpm dev`.

## Deploy

1. `pnpm dlx wrangler login` (your own Cloudflare account; no account id is stored in the repo).
2. Review `server/wrangler.toml`: models, `DAILY_CALL_CAP`, per-session limits.
3. `pnpm dlx wrangler deploy -c server/wrangler.toml`. The first deploy creates the `BudgetCounter` Durable Object (SQLite) from the migration.
4. Set `ALLOWED_ORIGIN` to the URL where the game is hosted (comma list allowed), deploy again.
5. Build the game with `VITE_AI_URL=https://static-fm-ai.<your-subdomain>.workers.dev`.
6. Check `GET /api/health`, then play with the network tab open: calls should return `200` and a `x-cache` header.

Optional: create a KV namespace for the response cache (`wrangler kv namespace create CACHE`) and uncomment the binding. Without it the Worker uses the Cache API, which only works on a custom domain, not on `*.workers.dev` (then answers simply are not cached).

## Spend protection

- Global counter in a SQLite Durable Object: `DAILY_CALL_CAP` model calls per UTC day (default 3000). When it is reached, or Workers AI answers error 3036, every client gets `budget_spent` and switches to templates until midnight UTC.
- Per session: 20 calls a minute and 120 a day (`SESSION_PER_MINUTE`, `SESSION_PER_DAY`), and 400 a day per hashed IP (`IP_PER_DAY`). Session ids are client generated, so the IP limit and the global cap are the real backstops.
- Cache hits cost nothing and are not counted. The cache key for radio is kind + beats + callbacks (no seed, no recent lines); for gigs and NPCs it is a hash of the request with the seed folded to 3 buckets.
- `max_tokens` is clamped server side. Personas live in `src/npc/personas.ts` and are looked up on the server by `npcId` (unknown ids get a 400, any `persona` a client sends is ignored), so a client cannot send its own system prompt.
- Total model time budget per request is about 3 s across the fallback list: later models are not tried once it is spent.
- Requests with no `Origin` header are rejected (403) unless `ALLOWED_ORIGIN` is `*`.
- Models are tried in order from `MODELS`. A deprecated or unavailable model (5028, 5035, 404) just moves to the next one.

## Files

- `worker.ts` routing, CORS, cache, budget, model call, validation.
- `validate.ts` request schemas and helpers (pure, unit tested).
- `budget.ts`, `budgetCounter.ts` limits and the Durable Object.
- `models.ts` ordered model fallback and answer extraction.
- `cache.ts` KV or Cache API response cache.
- `mock-server.mjs` zero-dependency local mock with fault injection.
