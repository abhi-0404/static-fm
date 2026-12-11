import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AIRouter } from '../../src/ai/router';
import { buildGigPrompt, buildRadioPrompt, isFameUpRequest, isRecapRequest, radioContext } from '../../src/ai/prompts';
import { TemplateProvider } from '../../src/ai/templates';
import { RadioSegmentSchema, type BeatData, type RadioRequest, type RadioSegment, type RecapFacts } from '../../src/ai/types';
import { validateGig, validateRadio } from '../../src/ai/validate';
import { HIGH_SALIENCE, beatFromEvent, phrase } from '../../src/radio/beats';
import { RadioStation } from '../../src/radio/station';
import { parseRequestBody } from '../../server/validate';
import { facts, fakeProvider, gigReq, gigWorld, makeSim, radioReq } from './aiFakes';

const recap: RecapFacts = {
  gigsDone: 3,
  cashEarned: 1240,
  topSpeedKmh: 187,
  longestAirS: 2.4,
  propsSmashed: 12,
  chasesEscaped: 2,
  busts: 1,
  fameTier: 3,
  fameTierName: 'Front Page',
  highlights: ['the Teal Comet guy got busted on Noodle Street after a 31 second chase', 'the Teal Comet guy caught 2.4 seconds of air on Pier Rd'],
};

const recapReq = (seed: number, over: Partial<RecapFacts> = {}): RadioRequest => {
  const data: BeatData = { kind: 'recap' };
  return radioReq({
    kind: 'dj',
    seed,
    facts: facts({ beats: [phrase(data, 'the Teal Comet guy')], beatData: [data], callbacks: [], recap: { ...recap, ...over } }),
  });
};

const fameReq = (seed: number, tier: number): RadioRequest => {
  const data: BeatData = { kind: 'fame_up', title: ['Who?', 'Local Rumour', 'Caller Favourite', 'Front Page', 'Port Halcyon Legend'][tier], count: tier };
  return radioReq({ kind: 'dj', seed, facts: facts({ beats: [phrase(data, 'the Teal Comet guy')], beatData: [data] }) });
};

const resprayReq = (seed: number): RadioRequest => {
  const data: BeatData = { kind: 'respray', street: 'Tumbleweed Street', color: 'pink', amount: 300 };
  return radioReq({ kind: 'dj', seed, facts: facts({ beats: [phrase(data, 'the Teal Comet guy')], beatData: [data] }) });
};

describe('respray radio beat', () => {
  it('scores 7 (an interruption) and phrases the garage visit from real event data', () => {
    const beat = beatFromEvent({ type: 'respray', t: 5, cost: 300, color: '#ff70a6', street: 'Tumbleweed Street' })!;
    expect(beat.salience).toBe(7);
    expect(beat.salience).toBeGreaterThanOrEqual(HIGH_SALIENCE);
    expect(beat.data).toMatchObject({ kind: 'respray', color: 'pink', amount: 300, street: 'Tumbleweed Street' });
    expect(phrase(beat.data, 'the Teal Comet guy')).toContain('$300');
  });

  it('has several funny template lines, all valid and filled from the beat', async () => {
    const provider = new TemplateProvider();
    const lines = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const seg = (await provider.radio(resprayReq(seed))) as RadioSegment;
      expect(validateRadio(seg, resprayReq(seed), 'template').ok).toBe(true);
      expect(seg.lines[0]!.text).not.toMatch(/[{}]/);
      lines.add(seg.lines[0]!.text);
    }
    expect(lines.size).toBeGreaterThanOrEqual(8);
    expect([...lines].some((l) => /pink/.test(l))).toBe(true);
  });
});

describe('fame tier-up segments', () => {
  it('template tier writes a 1-2 line host reaction naming the tier, for every tier', async () => {
    const provider = new TemplateProvider();
    for (let tier = 1; tier <= 4; tier++) {
      const names = new Set<string>();
      for (let seed = 1; seed <= 30; seed++) {
        const req = fameReq(seed, tier);
        const seg = (await provider.radio(req)) as RadioSegment;
        expect(RadioSegmentSchema.safeParse(seg).success).toBe(true);
        expect(validateRadio(seg, req, 'template').ok).toBe(true);
        expect(seg.kind).toBe('dj');
        expect(seg.lines.length).toBeLessThanOrEqual(2);
        expect(seg.lines[0]!.text).not.toMatch(/[{}]/);
        names.add(seg.lines[0]!.text);
      }
      expect(names.size).toBeGreaterThanOrEqual(3);
    }
    const seg = (await provider.radio(fameReq(2, 4))) as RadioSegment;
    expect(seg.lines[0]!.text).toContain('Port Halcyon Legend');
  });

  it('the remote prompt carries a fame_up context and the router validates it', async () => {
    const req = fameReq(1, 2);
    expect(isFameUpRequest(req)).toBe(true);
    expect(radioContext(req)).toBe('fame_up');
    const p = buildRadioPrompt(req);
    expect(p.system).toContain('FAME ANNOUNCEMENT');
    expect(JSON.parse(p.user)).toMatchObject({ context: 'fame_up' });
    // A remote answer with too many lines is rejected and the template answers instead.
    const tooLong: RadioSegment = { kind: 'dj', lines: Array.from({ length: 4 }, (_, i) => ({ speaker: 'Dusty Velour', voice: 'host' as const, text: `Line number ${i}` })), source: 'remote' };
    expect(validateRadio(tooLong, req, 'remote').ok).toBe(false);
    const router = new AIRouter({ providers: [fakeProvider('remote', { radio: async () => tooLong })] });
    const seg = await router.radio(req);
    expect(seg.source).toBe('template');
  });
});

describe('closing monologue (recap)', () => {
  it('template tier writes 2-4 host lines that use the night facts, with variety', async () => {
    const provider = new TemplateProvider();
    const openers = new Set<string>();
    let sawStat = 0;
    let sawBest = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const req = recapReq(seed);
      const seg = (await provider.radio(req)) as RadioSegment;
      expect(RadioSegmentSchema.safeParse(seg).success).toBe(true);
      expect(validateRadio(seg, req, 'template').ok).toBe(true);
      expect(seg.lines.length).toBeGreaterThanOrEqual(2);
      expect(seg.lines.length).toBeLessThanOrEqual(4);
      expect(seg.lines.every((l) => l.voice === 'host')).toBe(true);
      const joined = seg.lines.map((l) => l.text).join(' ');
      expect(joined).not.toMatch(/[{}]|undefined|NaN/);
      expect(joined).not.toMatch(new RegExp('[\\u2013\\u2014]'));
      openers.add(seg.lines[0]!.text);
      if (/\$1,240|187 km\/h|12 props|3 gigs|2 times|2\.4 seconds/.test(joined)) sawStat++;
      if (/busted on Noodle Street|2\.4 seconds of air/.test(joined)) sawBest++;
    }
    expect(openers.size).toBeGreaterThanOrEqual(4);
    expect(sawStat).toBeGreaterThan(30);
    expect(sawBest).toBeGreaterThan(10);
  });

  it('never boasts about zeros: a quiet night still gets a valid sign-off', async () => {
    const provider = new TemplateProvider();
    const quiet = { gigsDone: 0, cashEarned: 0, propsSmashed: 0, chasesEscaped: 0, busts: 0, longestAirS: 0, highlights: [] };
    for (let seed = 1; seed <= 40; seed++) {
      const req = recapReq(seed, quiet);
      const seg = (await provider.radio(req)) as RadioSegment;
      expect(validateRadio(seg, req, 'template').ok).toBe(true);
      const joined = seg.lines.map((l) => l.text).join(' ');
      expect(joined).not.toMatch(/\b0 (props|gigs|gig)\b/);
      expect(joined).not.toMatch(/Busted 0|escaped 0 times/);
    }
  });

  it('the remote prompt has the recap context and numbers, and the answer must be 2-4 lines', async () => {
    const req = recapReq(3);
    expect(isRecapRequest(req)).toBe(true);
    const p = buildRadioPrompt(req);
    expect(p.system).toContain('CLOSING MONOLOGUE');
    expect(p.system).toContain('2 to 4 lines');
    const user = JSON.parse(p.user) as { context: string; recap: RecapFacts };
    expect(user.context).toBe('recap');
    expect(user.recap).toMatchObject({ gigsDone: 3, fameTierName: 'Front Page' });
    expect(p.maxTokens).toBeGreaterThan(300);

    const oneLine: RadioSegment = { kind: 'dj', lines: [{ speaker: 'Dusty Velour', voice: 'host', text: 'Goodnight everyone.' }], source: 'remote' };
    expect(validateRadio(oneLine, req, 'remote').ok).toBe(false);
    const good: RadioSegment = { kind: 'dj', lines: [...oneLine.lines, { speaker: 'Dusty Velour', voice: 'host', text: 'Drive safe, or do not.' }], source: 'remote' };
    expect(validateRadio(good, req, 'remote').ok).toBe(true);
    // Ordinary dj requests are unchanged: a single line is fine.
    expect(validateRadio(oneLine, radioReq(), 'remote').ok).toBe(true);
  });

  it('the Worker accepts the recap facts and the fame tier in the request schemas', () => {
    const body = JSON.stringify(recapReq(5));
    const parsed = parseRequestBody('radio', body);
    expect(parsed.ok).toBe(true);
    if (parsed.ok && parsed.value.route === 'radio') expect(parsed.value.req.facts.recap?.fameTierName).toBe('Front Page');
    const gig = parseRequestBody('gig', JSON.stringify({ ...gigReq(), world: gigWorld({ fameTier: 3 }) }));
    expect(gig.ok).toBe(true);
    if (gig.ok && gig.value.route === 'gig') expect(gig.value.req.world.fameTier).toBe(3);
    expect(parseRequestBody('gig', JSON.stringify({ ...gigReq(), world: gigWorld({ fameTier: 9 }) })).ok).toBe(false);
  });
});

describe('fame in gig generation', () => {
  it('the prompt mentions fameTier and a higher base payout', () => {
    const rookie = JSON.parse(buildGigPrompt({ ...gigReq(), world: gigWorld({ fameTier: 0 }) }).user) as { fameTier: number };
    const legend = buildGigPrompt({ ...gigReq(), world: gigWorld({ fameTier: 4 }) });
    expect(rookie.fameTier).toBe(0);
    expect((JSON.parse(legend.user) as { fameTier: number }).fameTier).toBe(4);
    expect(legend.system).toMatch(/near 630/);
  });

  it('validation lifts a rookie payout for a famous player', () => {
    const base = {
      id: 'x',
      type: 'delivery',
      title: 'Cheap Errand',
      giver: 'Saffron Delgado',
      brief: 'Take the box over there and do not shake it.',
      steps: [{ label: 'Pick up', at: 'pier', timeLimit: 60 }],
      payout: 100,
      rules: {},
      source: 'remote',
    };
    const world = gigWorld({ landmarks: [{ id: 'pier', name: 'Pier', blurb: 'x', zone: 'beach' }], fameTier: 4 });
    const lifted = validateGig(base, { world, seed: 1 }, 'remote', 'id-1');
    expect(lifted.ok && lifted.value.payout).toBe(340);
    const rookie = validateGig(base, { world: { ...world, fameTier: 0 }, seed: 1 }, 'remote', 'id-2');
    expect(rookie.ok && rookie.value.payout).toBe(100);
  });
});

describe('RadioStation sign-off', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('drops the queue, airs the closing monologue last, and reports when it is done', async () => {
    const sim = makeSim();
    const spoken: string[] = [];
    const voice = {
      name: 'fake',
      ready: () => true,
      speak: async (l: { text: string }) => void spoken.push(l.text),
      stop: () => undefined,
    };
    const ai = {
      radio: vi.fn(async (req: RadioRequest): Promise<RadioSegment> => {
        const isRecap = req.facts.beatData?.[0]?.kind === 'recap';
        return {
          kind: req.kind,
          lines: isRecap
            ? [
                { speaker: 'Dusty Velour', voice: 'host', text: 'That is the night.' },
                { speaker: 'Dusty Velour', voice: 'host', text: 'Goodnight, Port Halcyon.' },
              ]
            : [{ speaker: 'Dusty Velour', voice: 'host', text: 'regular chatter' }],
          source: 'template',
        };
      }),
    } as unknown as AIRouter;
    const station = new RadioStation(sim, ai, voice, { intro: false });
    const aired: { special?: string; about: boolean }[] = [];
    station.onAired((a) => aired.push(a));

    const tick = async (seconds: number) => {
      for (let i = 0; i < seconds * 10; i++) {
        sim.state.time += 0.1;
        station.update(0.1);
        await vi.advanceTimersByTimeAsync(100);
      }
    };
    const pending = station.signOff(recap);
    await tick(1);
    const so = await pending;
    expect(so.segment.lines.map((l) => l.text)).toEqual(['That is the night.', 'Goodnight, Port Halcyon.']);
    let finished = false;
    void so.done.then(() => (finished = true));
    await tick(8);
    expect(finished).toBe(true);
    expect(spoken).toEqual(['That is the night.', 'Goodnight, Port Halcyon.']);
    expect(aired).toEqual([expect.objectContaining({ special: 'recap', about: false })]);
    // Nothing else may air once the night is closing.
    station.announceFameUp(2, 'Caller Favourite');
    await tick(3);
    expect(spoken).toHaveLength(2);
  });

  it('done resolves immediately when the station is off, and when skip() cuts the monologue', async () => {
    const sim = makeSim();
    const ai = {
      radio: vi.fn(async (req: RadioRequest): Promise<RadioSegment> => ({
        kind: req.kind,
        lines: [
          { speaker: 'Dusty Velour', voice: 'host', text: 'First line of a long goodbye.' },
          { speaker: 'Dusty Velour', voice: 'host', text: 'Second line of a long goodbye.' },
        ],
        source: 'template',
      })),
    } as unknown as AIRouter;
    const voice = { name: 'fake', ready: () => true, speak: () => new Promise<void>((r) => setTimeout(r, 5000)), stop: () => undefined };
    const station = new RadioStation(sim, ai, voice, { intro: false });
    const pending = station.signOff(recap);
    for (let i = 0; i < 10; i++) {
      sim.state.time += 0.1;
      station.update(0.1);
      await vi.advanceTimersByTimeAsync(100);
    }
    const so = await pending;
    let finished = false;
    void so.done.then(() => (finished = true));
    for (let i = 0; i < 10; i++) {
      sim.state.time += 0.1;
      station.update(0.1);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(finished).toBe(false);
    station.skip();
    await vi.advanceTimersByTimeAsync(10);
    expect(finished).toBe(true);
  });
});
