/**
 * Cache key for radio requests, shared by the client router and the Worker so both cache the same way.
 * Pure: no DOM, no Vite.
 */
import type { RadioRequest } from './types';

/**
 * kind + beats + callbacks. The seed and recentLines are deliberately NOT part of the key: they change on every
 * request, so keying on them would make the cache useless. When there is nothing factual to talk about
 * (no beats and no callbacks) the answer is pure filler, so the seed is folded into `seedBuckets` buckets
 * to keep fillers from repeating forever. Pass Infinity to key on the full seed (effectively no sharing).
 */
export function radioCacheKey(req: RadioRequest, seedBuckets = Number.POSITIVE_INFINITY): string {
  const { kind, facts } = req;
  const empty = facts.beats.length === 0 && facts.callbacks.length === 0;
  const bucket = empty ? (Number.isFinite(seedBuckets) ? req.seed % seedBuckets : req.seed) : null;
  // A closing monologue quotes this player's own night (gigs, cash, highlights): key on those facts too, so a cached
  // sign-off is never replayed to a different player who happens to share the same alias.
  const recap = facts.recap ?? null;
  return JSON.stringify(['radio', kind, facts.beats, facts.callbacks, bucket, recap]);
}
