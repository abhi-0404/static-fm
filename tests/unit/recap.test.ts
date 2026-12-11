import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/core/events';
import { NightClock, NIGHT_SKY_SPAN, DEFAULT_NIGHT_SECONDS, parseNightSeconds, skyClockString } from '../../src/game/night';
import { NightLedger, RECAP_TITLE, bestQuotes, buildRecap, cashEarned, longestAir, recapText, toRecapFacts, topMoments } from '../../src/game/recap';
import type { SimStats } from '../../src/sim/types';
import type { AiredLineView } from '../../src/ui/contracts';
import { drawRecapCanvas } from '../../src/ui/recapCanvas';

const stats = (over: Partial<SimStats> = {}): SimStats => ({
  crashes: 3,
  nearMisses: 9,
  propsSmashed: 12,
  carsTaken: 1,
  chasesEscaped: 2,
  busts: 1,
  gigsDone: 3,
  topSpeed: 52, // m/s = 187 km/h
  distance: 4000,
  airTime: 5,
  ...over,
});

const line = (over: Partial<AiredLineView> & { text: string }): AiredLineView => ({
  speaker: 'Dusty Velour',
  voice: 'host',
  segment: 'dj',
  source: 'template',
  at: 10,
  salience: 5,
  about: true,
  segmentId: 1,
  ...over,
});

const events: GameEvent[] = [
  { type: 'cash_changed', t: 1, cash: 700, delta: 200, reason: 'gig payout' },
  { type: 'cash_changed', t: 2, cash: 600, delta: -100, reason: 'busted: fined by the courts' },
  { type: 'cash_changed', t: 3, cash: 1100, delta: 500, reason: 'gig payout' },
  { type: 'big_air', t: 4, airTime: 1.4, street: 'Pier Rd' },
  { type: 'big_air', t: 5, airTime: 2.46, street: 'Pier Rd' },
  { type: 'chase_ended', t: 6, outcome: 'escaped', duration: 33, street: 'Noodle Street' },
  { type: 'chase_ended', t: 7, outcome: 'busted', duration: 12, street: 'Gravy Boulevard' },
  ...Array.from({ length: 5 }, (_, i): GameEvent => ({ type: 'prop_smashed', t: 8 + i, prop: 'hydrant', street: 'Gullwing Ave' })),
  { type: 'prop_smashed', t: 14, prop: 'mailbox', street: 'Gullwing Ave' },
  { type: 'gig_completed', t: 15, gigId: 'g1', title: 'Hot Take Delivery', payout: 220, bonus: 0, time: 60 },
  { type: 'district_entered', t: 16, district: 'Old Marrow' },
];

describe('recap data assembly', () => {
  it('sums positive cash only, takes the longest jump, and converts top speed to km/h', () => {
    expect(cashEarned(events)).toBe(700);
    expect(longestAir(events)).toBe(2.5);
    expect(cashEarned([])).toBe(0);
    expect(longestAir([])).toBe(0);
  });

  it('picks the biggest moments, one per kind, folding prop spam into one story', () => {
    const top = topMoments(events, 'the Teal Comet guy');
    expect(top[0]).toContain('busted');
    expect(top.length).toBeLessThanOrEqual(4);
    expect(top.some((t) => /smashed 5 hydrants/.test(t))).toBe(true);
    expect(top.filter((t) => /shook the cops|busted/.test(t))).toHaveLength(2);
    expect(new Set(top).size).toBe(top.length);
    expect(topMoments([], 'x')).toEqual([]);
  });

  it('chooses the three highest-salience quotes, one per segment, never the intro, tier-ups or sign-off', () => {
    const lines: AiredLineView[] = [
      line({ text: 'Welcome to STATIC FM.', special: 'intro', salience: 0, about: false, segmentId: 1 }),
      line({ text: 'A small thing happened.', salience: 3, segmentId: 2 }),
      line({ text: 'Busted on Noodle Street!', salience: 10, segmentId: 3 }),
      line({ text: 'And that is the second line of the bust.', salience: 10, segmentId: 3 }),
      line({ text: 'Mildred here, I saw the hydrant fly.', speaker: 'Mildred, 84', voice: 'caller', segment: 'caller', salience: 6, segmentId: 4 }),
      line({ text: 'You escaped!', salience: 9, segmentId: 5 }),
      line({ text: 'Fame fame fame.', special: 'fame_up', salience: 8, about: false, segmentId: 6 }),
      line({ text: 'Goodnight.', special: 'recap', salience: 9, about: false, segmentId: 7 }),
      line({ text: 'Busted on Noodle Street!', salience: 10, segmentId: 8 }),
    ];
    const quotes = bestQuotes(lines);
    expect(quotes.map((q) => q.text)).toEqual(['Busted on Noodle Street!', 'You escaped!', 'Mildred here, I saw the hydrant fly.']);
    expect(quotes[2]).toMatchObject({ speaker: 'Mildred, 84', segment: 'caller' });
    expect(quotes.map((q) => q.salience)).toEqual([10, 9, 6]);
  });

  it('falls back to any non-announcement line when nothing was about the player', () => {
    const quotes = bestQuotes([
      line({ text: 'Welcome.', special: 'intro', about: false, salience: 0 }),
      line({ text: 'A caller says hi.', segment: 'caller', about: false, salience: 0, segmentId: 2 }),
    ]);
    expect(quotes.map((q) => q.text)).toEqual(['A caller says hi.']);
  });

  it('assembles the whole card from events, aired lines and stats', () => {
    const data = buildRecap({
      events,
      lines: [line({ text: 'Busted on Noodle Street!', salience: 10 })],
      stats: stats(),
      fame: { points: 150, tier: 3, tierName: 'Front Page' },
      alias: 'the Teal Comet guy',
      signOff: [
        { speaker: 'Dusty Velour', text: 'That is the night.' },
        { speaker: 'Dusty Velour', text: 'Goodnight, Port Halcyon.' },
      ],
      durationS: 720,
    });
    expect(data.title).toBe(RECAP_TITLE);
    expect(data.title).toBe('YOUR NIGHT ON STATIC FM');
    expect(data).toMatchObject({ alias: 'the Teal Comet guy', fameTier: 3, fameTierName: 'Front Page', famePoints: 150, durationS: 720 });
    expect(data.stats).toEqual({ gigsDone: 3, cashEarned: 700, topSpeedKmh: 187, longestAirS: 2.5, propsSmashed: 12, chasesEscaped: 2, busts: 1 });
    expect(data.quotes).toHaveLength(1);
    expect(data.signOff).toEqual({ speaker: 'Dusty Velour', text: 'Goodnight, Port Halcyon.' });
    expect(data.highlights.length).toBeGreaterThan(0);
    const again = buildRecap({ events, lines: [line({ text: 'Busted on Noodle Street!', salience: 10 })], stats: stats(), fame: { points: 150, tier: 3, tierName: 'Front Page' }, alias: 'the Teal Comet guy', signOff: [{ speaker: 'Dusty Velour', text: 'x' }], durationS: 720 });
    expect(again.stats).toEqual(data.stats);
    expect(buildRecap({ events: [], lines: [], stats: stats({ gigsDone: 0, topSpeed: 0 }), fame: { points: 0, tier: 0, tierName: 'Who?' }, alias: 'x', durationS: 1 }).signOff).toBeNull();
  });

  it('produces the closing-monologue facts and a clipboard text without long dashes', () => {
    const data = buildRecap({ events, lines: [line({ text: 'Busted on Noodle Street!', salience: 10 })], stats: stats(), fame: { points: 150, tier: 3, tierName: 'Front Page' }, alias: 'the Teal Comet guy', signOff: [{ speaker: 'Dusty Velour', text: 'Goodnight.' }], durationS: 720 });
    const facts = toRecapFacts(data);
    expect(facts).toMatchObject({ gigsDone: 3, cashEarned: 700, topSpeedKmh: 187, fameTier: 3, fameTierName: 'Front Page', busts: 1 });
    expect(facts.highlights).toEqual(data.highlights);
    const text = recapText(data);
    expect(text).toContain('YOUR NIGHT ON STATIC FM');
    expect(text).toContain('the Teal Comet guy');
    expect(text).toContain('$700');
    expect(text).toContain('187 km/h');
    expect(text).toContain('Busted on Noodle Street!');
    expect(text).not.toMatch(new RegExp('[\\u2013\\u2014]'));
  });

  it('the ledger keeps every event, beyond the EventBus window', () => {
    const ledger = new NightLedger();
    for (let i = 0; i < 1200; i++) ledger.record({ type: 'near_miss', t: i, speed: 20, street: 'x' });
    expect(ledger.events).toHaveLength(1200);
  });

  it('draws the PNG card at a fixed size when a canvas is available', () => {
    if (typeof document === 'undefined') return; // unit tests run in Node: the real canvas path is covered by the e2e test
    const data = buildRecap({ events, lines: [], stats: stats(), fame: { points: 0, tier: 0, tierName: 'Who?' }, alias: 'x', durationS: 1 });
    expect(drawRecapCanvas(data).width).toBe(1600);
  });
});

describe('the night clock', () => {
  it('runs on sim time and ends at its length', () => {
    const night = new NightClock(100);
    expect(night.progress(0)).toBe(0);
    expect(night.progress(50)).toBe(0.5);
    expect(night.progress(500)).toBe(1);
    expect(night.isOver(99.9)).toBe(false);
    expect(night.isOver(100)).toBe(true);
    expect(night.remaining(40)).toBe(60);
    expect(night.skyClock(0)).toBe(0);
    expect(night.skyClock(100)).toBeCloseTo(NIGHT_SKY_SPAN);
    expect(night.skyClock(100, 0.5)).toBeCloseTo(0.3);
  });

  it('announces the in-world time the sky shows: 7:30 PM at golden hour to 6:00 AM at sunrise, at any night length', () => {
    expect(skyClockString(0)).toBe('7:30 PM');
    expect(skyClockString(0.12)).toBe('9:05 PM'); // sunset key
    expect(skyClockString(0.4)).toBe('12:45 AM'); // full night key
    expect(skyClockString(NIGHT_SKY_SPAN)).toBe('6:00 AM'); // sunrise key
    expect(skyClockString(Number.NaN)).toBe('7:30 PM');
    for (const len of [30, 720, 3600]) {
      const night = new NightClock(len);
      expect(night.timeString(0)).toBe('7:30 PM');
      expect(night.timeString(len / 2)).toBe('12:45 AM');
      expect(night.timeString(len)).toBe('6:00 AM');
      expect(night.timeString(len * 3)).toBe('6:00 AM'); // clamps at sign-off
    }
    // starting mid-loop (?clock=0.4): the string follows the sky's own clock
    expect(new NightClock(100).timeString(0, 0.4)).toBe(skyClockString(0.4));
  });

  it('never goes backwards in clock time over a night (PM into AM only once)', () => {
    const night = new NightClock(600);
    const minutes = (s: string): number => {
      const m = /^(\d+):(\d\d) (AM|PM)$/.exec(s)!;
      return ((Number(m[1]) % 12) + (m[3] === 'PM' ? 12 : 0)) * 60 + Number(m[2]);
    };
    let prev = -1;
    let wraps = 0;
    for (let t = 0; t <= 600; t += 5) {
      const mins = minutes(night.timeString(t));
      if (mins < prev) wraps++;
      prev = mins;
    }
    expect(wraps).toBe(1); // midnight
  });

  it('parses ?night=seconds with sane bounds', () => {
    expect(parseNightSeconds(null)).toBe(DEFAULT_NIGHT_SECONDS);
    expect(parseNightSeconds('')).toBe(DEFAULT_NIGHT_SECONDS);
    expect(parseNightSeconds('abc')).toBe(DEFAULT_NIGHT_SECONDS);
    expect(parseNightSeconds('90')).toBe(90);
    expect(parseNightSeconds('1')).toBe(5);
    expect(parseNightSeconds('999999')).toBe(7200);
    expect(DEFAULT_NIGHT_SECONDS).toBe(720);
  });
});
