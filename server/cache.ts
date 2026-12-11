/** Response cache keyed by a hash of the request. KV when bound, otherwise the Cache API, otherwise none. */
import { radioCacheKey } from '../src/ai/cacheKey';
import type { Env } from './env';
import type { ParsedRequest } from './validate';

const TTL_SECONDS = 3600;

/** SHA-256 hex of a string. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Cache key for a request. Radio: kind + beats + callbacks (see radioCacheKey; filler segments with no beats are
 * folded into 3 seed buckets so they do not repeat forever). Gig and NPC: the whole request with the seed folded
 * to 3 buckets, so identical situations reuse an answer but not forever the same one.
 */
export function cacheKeyText(parsed: ParsedRequest): string {
  if (parsed.route === 'radio') return radioCacheKey(parsed.req, 3);
  const { seed, ...rest } = parsed.req;
  return JSON.stringify([parsed.route, rest, seed % 3]);
}

function cacheApi(): Cache | undefined {
  const storage = (globalThis as { caches?: { default?: Cache } }).caches;
  return storage?.default;
}

export async function cacheGet(env: Env, key: string): Promise<string | null> {
  if (env.CACHE) return env.CACHE.get(`ai:${key}`);
  const hit = await cacheApi()?.match(new Request(`https://cache.invalid/${key}`));
  return hit ? hit.text() : null;
}

export async function cachePut(env: Env, key: string, value: string): Promise<void> {
  if (env.CACHE) {
    await env.CACHE.put(`ai:${key}`, value, { expirationTtl: TTL_SECONDS });
    return;
  }
  await cacheApi()?.put(
    new Request(`https://cache.invalid/${key}`),
    new Response(value, { headers: { 'cache-control': `max-age=${TTL_SECONDS}` } }),
  );
}
