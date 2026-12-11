import { describe, expect, it } from 'vitest';
import { radioCacheKey } from '../../src/ai/cacheKey';
import type { RadioRequest, RecapFacts } from '../../src/ai/types';

const recap = (over: Partial<RecapFacts> = {}): RecapFacts => ({
  gigsDone: 1,
  cashEarned: 300,
  topSpeedKmh: 140,
  longestAirS: 2.4,
  propsSmashed: 3,
  chasesEscaped: 1,
  busts: 0,
  fameTier: 1,
  fameTierName: 'Local Rumour',
  highlights: ['jumped the canal'],
  ...over,
});

const req = (r?: RecapFacts, seed = 1): RadioRequest => ({
  kind: 'dj',
  seed,
  facts: {
    beats: ["the Red Comet guy's night on STATIC FM is over and the host is signing off"],
    callbacks: [],
    heat: 0,
    cash: 300,
    district: 'Docks',
    street: 'Tumbleweed Street',
    timeOfDay: '5:40 AM',
    playerAlias: 'the Red Comet guy',
    recentLines: [],
    recap: r,
  },
});

describe('radioCacheKey', () => {
  it('gives two nights with the same alias but different stats different keys', () => {
    expect(radioCacheKey(req(recap()), 3)).not.toBe(radioCacheKey(req(recap({ gigsDone: 4, cashEarned: 900 })), 3));
  });

  it('still shares a key for identical recap facts, regardless of seed', () => {
    expect(radioCacheKey(req(recap(), 1), 3)).toBe(radioCacheKey(req(recap(), 2), 3));
  });

  it('is unchanged in shape for ordinary requests without a recap', () => {
    expect(radioCacheKey(req(undefined, 1))).toBe(radioCacheKey(req(undefined, 9)));
  });
});
