import { describe, expect, it } from 'vitest';
import { Rng, hashString } from '../../src/core/rng';

describe('Rng', () => {
  it('replays the same sequence for the same seed', () => {
    const a = new Rng(1234);
    const b = new Rng(1234);
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next());
  });

  it('differs between seeds and stays in [0, 1)', () => {
    const a = new Rng(1);
    const b = new Rng(2);
    expect(a.next()).not.toBe(b.next());
    const r = new Rng(99);
    for (let i = 0; i < 1000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('forks independent streams without disturbing the parent order', () => {
    const a = new Rng(5);
    const b = new Rng(5);
    a.fork(1);
    b.fork(1);
    expect(a.next()).toBe(b.next());
    expect(new Rng(5).fork(1).next()).not.toBe(new Rng(5).fork(2).next());
  });

  it('hashString is stable', () => {
    expect(hashString('halcyon')).toBe(hashString('halcyon'));
    expect(hashString('a')).not.toBe(hashString('b'));
  });
});
