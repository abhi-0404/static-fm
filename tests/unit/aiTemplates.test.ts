import { describe, expect, it } from 'vitest';
import { AD_ANY, AD_BY_CLASS } from '../../src/ai/templates/radioAd';
import { CALLER_SAYS, HOST_TO_CALLER } from '../../src/ai/templates/radioCaller';
import { DJ_ALSO, DJ_CALLBACK, DJ_GENERIC, DJ_INTRO_OPEN, DJ_INTRO_TEASE, DJ_REACT, DJ_TAG } from '../../src/ai/templates/radioDj';
import { NEWS_FOLLOWUP, NEWS_HEADLINE } from '../../src/ai/templates/radioNews';
import { TRAFFIC_ANY, TRAFFIC_HAZARD } from '../../src/ai/templates/radioTraffic';
import { GIG_TEMPLATES } from '../../src/ai/templates/gigData';
import { canFill, fill, ordinal, Picker } from '../../src/ai/templates/grammar';
import { TemplateProvider } from '../../src/ai/templates';
import { GIG_TYPES, SEGMENT_KINDS } from '../../src/ai/types';
import { validateGig, validateNpc, validateRadio } from '../../src/ai/validate';
import { Rng } from '../../src/core/rng';
import { NPC_CHARACTERS } from '../../src/npc/characters';
import { facts, gigReq, gigWorld, npcReq, radioReq, sampleBeat } from './aiFakes';

const flat = (...pools: (readonly string[] | Record<string, readonly string[] | undefined>)[]): string[] =>
  pools.flatMap((p) => (Array.isArray(p) ? p : Object.values(p).flatMap((v) => v ?? [])));

describe('grammar', () => {
  it('fills slots, capitalises {Slot}, and refuses holes', () => {
    expect(fill('{Alias} hit {kmh} km/h', { alias: 'the Teal Comet guy', kmh: 90 })).toBe('The Teal Comet guy hit 90 km/h');
    expect(canFill('{alias} on {street}', { alias: 'x' })).toBe(false);
    expect(() => fill('{street}', {})).toThrow();
  });

  it('formats ordinals', () => {
    expect([2, 3, 11, 21, 22, 113].map(ordinal)).toEqual(['second', 'third', 'eleventh', '21st', '22nd', '113th']);
  });

  it('never repeats a template until the pool is used up', () => {
    const picker = new Picker();
    const rng = new Rng(3);
    const pool = ['a', 'b', 'c', 'd', 'e', 'f'];
    const seen = Array.from({ length: 6 }, () => picker.pick('k', pool, rng, {}));
    expect(new Set(seen).size).toBe(6);
  });
});

describe('anti-repeat', () => {
  it('cycles a pool completely before any template returns, whatever the pool size', () => {
    for (const size of [2, 3, 5, 8, 13, 31]) {
      const pool = Array.from({ length: size }, (_, i) => `line ${i}`);
      const picker = new Picker();
      const rng = new Rng(size);
      const picks = Array.from({ length: size * 4 }, () => picker.pick('k', pool, rng, {})!);
      for (let i = 0; i + size <= picks.length; i++) expect(new Set(picks.slice(i, i + size)).size).toBe(size);
    }
  });

  it('only repeats a template that cannot be avoided: slots limit the fillable set', () => {
    const picker = new Picker();
    const rng = new Rng(5);
    const pool = ['plain a', 'plain b', 'needs {street} x', 'needs {street} y'];
    // no street: only two fillable, so they alternate
    const noStreet = Array.from({ length: 6 }, () => picker.pick('k', pool, rng, {})!);
    for (let i = 1; i < noStreet.length; i++) expect(noStreet[i]).not.toBe(noStreet[i - 1]);
    // the street slot opens up two never-used templates: they go first
    const withStreet = Array.from({ length: 2 }, () => picker.pick('k', pool, rng, { street: 'Kelp Court' })!);
    expect(withStreet.every((t) => t.startsWith('needs'))).toBe(true);
    expect(new Set(withStreet).size).toBe(2);
  });

  it('does not reuse a line that aired in the last 20 lines, even through another pool', () => {
    const picker = new Picker();
    const rng = new Rng(9);
    const shared = 'This is STATIC FM, eighty-eight point eight.';
    picker.pick('pool:a', [shared], rng, {});
    // pool:b offers the shared line and a different one; the shared one just aired, so the other must win every time
    for (let i = 0; i < 5; i++) {
      const p = new Picker();
      p.pick('pool:a', [shared], new Rng(i), {});
      expect(p.pick('pool:b', [shared, 'A different line.'], new Rng(i + 100), {})).toBe('A different line.');
    }
    // but if it is the only fillable choice it is still used (the template tier always answers)
    expect(picker.pick('pool:c', [shared], rng, {})).toBe(shared);
  });

  it('avoids lines that aired from another tier (facts.recentLines)', () => {
    for (let i = 0; i < 10; i++) {
      const p = new Picker();
      p.noteAired(['Aired elsewhere.']);
      expect(p.pick('k', ['Aired elsewhere.', 'Fresh one.'], new Rng(i), {})).toBe('Fresh one.');
    }
  });

  it('the radio never repeats a lead line within 5 segments while other variants exist', async () => {
    const provider = new TemplateProvider();
    const idleFacts = facts({ beats: [], beatData: undefined, callbacks: [] });
    const reactFacts = facts({
      beats: ['the Teal Comet guy slammed into a police car on Gullwing Ave at 80 km/h'],
      beatData: [{ kind: 'crash_cop', street: 'Gullwing Ave', kmh: 80 }],
    });
    for (const [label, f] of [
      ['idle', idleFacts],
      ['crash_cop', reactFacts],
    ] as const) {
      const recent: string[] = [];
      for (let i = 0; i < 80; i++) {
        const seg = (await provider.radio(radioReq({ kind: 'dj', seed: 100 + i * 31, facts: f }))) as { lines: { text: string }[] };
        const first = seg.lines[0]!.text;
        // the lead line comes from a pool of 6 or more, so it cannot appear again within the last 5 segments
        expect(recent.slice(-5), `${label} segment ${i}`).not.toContain(first);
        recent.push(first);
      }
    }
  });

  it('the intro tease and opener do not repeat while variants remain', async () => {
    const provider = new TemplateProvider();
    const req = (seed: number) =>
      radioReq({ kind: 'dj', seed, facts: facts({ timeOfDay: '7:30 PM', beats: ['x has just arrived'], beatData: [{ kind: 'intro' }] }) });
    const teases: string[] = [];
    for (let i = 0; i < DJ_INTRO_TEASE.length; i++) {
      const seg = (await provider.radio(req(i + 1))) as { lines: { text: string }[] };
      teases.push(seg.lines[1]!.text);
    }
    expect(new Set(teases).size).toBe(DJ_INTRO_TEASE.length);
  });
});

describe('template content volume', () => {
  it('has at least 250 distinct fragments across the five segment kinds', () => {
    const all = new Set(
      flat(DJ_REACT, DJ_GENERIC, DJ_CALLBACK, DJ_TAG, DJ_ALSO, DJ_INTRO_OPEN, DJ_INTRO_TEASE, CALLER_SAYS, HOST_TO_CALLER, NEWS_HEADLINE, NEWS_FOLLOWUP, AD_ANY, AD_BY_CLASS, TRAFFIC_ANY, TRAFFIC_HAZARD),
    );
    expect(all.size).toBeGreaterThanOrEqual(250);
  });

  it('has 15+ gig templates covering all six gig types', () => {
    expect(GIG_TEMPLATES.length).toBeGreaterThanOrEqual(15);
    for (const t of GIG_TYPES) expect(GIG_TEMPLATES.some((g) => g.type === t)).toBe(true);
  });

  it('never uses em or en dashes anywhere in the content', () => {
    const text = JSON.stringify([DJ_REACT, DJ_INTRO_OPEN, DJ_INTRO_TEASE, CALLER_SAYS, NEWS_HEADLINE, AD_ANY, TRAFFIC_ANY, GIG_TEMPLATES]);
    expect(text).not.toMatch(/[\u2013\u2014]/);
  });
});

describe('session intro (template tier)', () => {
  const introReq = (seed: number) =>
    radioReq({
      kind: 'dj',
      seed,
      facts: facts({
        timeOfDay: '10:30 PM',
        beats: ['the Mystery Motorist has just arrived in Port Halcyon and stepped out by the STATIC FM tower'],
        beatData: [{ kind: 'intro' }],
      }),
    });

  it('has several opener and tease variants', () => {
    expect(DJ_INTRO_OPEN.length).toBeGreaterThanOrEqual(5);
    expect(DJ_INTRO_TEASE.length).toBeGreaterThanOrEqual(4);
  });

  it('welcomes listeners live from Port Halcyon with the time of day, then teases the player', async () => {
    const provider = new TemplateProvider();
    const openers = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const seg = (await provider.radio(introReq(seed))) as { kind: string; lines: { speaker: string; voice: string; text: string }[] };
      expect(seg.kind).toBe('dj');
      expect(seg.lines).toHaveLength(2);
      expect(seg.lines.every((l) => l.voice === 'host' && l.speaker === 'Dusty Velour')).toBe(true);
      const [open, tease] = seg.lines.map((l) => l.text) as [string, string];
      expect(open).toMatch(/STATIC FM/);
      expect(open).toMatch(/88\.8|eighty-eight point eight/i);
      expect(open).toContain('Port Halcyon');
      expect(open).toContain('10:30 PM');
      expect(tease).toMatch(/tower/);
      expect(tease).toMatch(/feeling about you/);
      expect(open + tease).not.toMatch(/\{|\}|[\u2013\u2014]/);
      expect(validateRadio(seg, introReq(seed), 'template').ok).toBe(true);
      openers.add(open);
    }
    expect(openers.size).toBeGreaterThanOrEqual(4);
  });
});

describe('TemplateProvider radio', () => {
  it('answers 1000 varied requests with valid segments, 200+ unique lines and no unfilled slots', async () => {
    const provider = new TemplateProvider();
    const lines = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const kind = SEGMENT_KINDS[i % SEGMENT_KINDS.length]!;
      const quiet = i % 11 === 0;
      const beats = quiet ? [] : [sampleBeat(i), sampleBeat(i + 5)];
      const req = radioReq({
        kind,
        seed: 1000 + i * 7919,
        facts: facts({
          beats: beats.map((b) => b.text),
          beatData: i % 13 === 0 ? undefined : beats.map((b) => b.data),
          callbacks: i % 3 === 0 ? ['the Teal Comet guy smashed 3 hydrants on Gullwing Ave'] : [],
          heat: i % 6,
        }),
      });
      const checked = validateRadio(await provider.radio(req), req, 'template');
      expect(checked.ok, checked.ok ? '' : checked.reason).toBe(true);
      if (!checked.ok) return;
      for (const l of checked.value.lines) {
        expect(l.text).not.toMatch(/[{}]|undefined|NaN|null/);
        lines.add(l.text);
      }
    }
    expect(lines.size).toBeGreaterThanOrEqual(200);
  });

  it('mentions the real facts (street, count, speed) in its lines', async () => {
    const provider = new TemplateProvider();
    const beat = { kind: 'props' as const, street: 'Kelp Court', thing: 'hydrant', count: 4, nth: 3 };
    const seen = new Set<string>();
    for (let seed = 1; seed < 40; seed++) {
      const req = radioReq({ seed, facts: facts({ beats: ['the Teal Comet guy smashed 4 hydrants on Kelp Court'], beatData: [beat] }) });
      const seg = (await provider.radio(req)) as { lines: { text: string }[] };
      seg.lines.forEach((l) => seen.add(l.text));
    }
    const joined = [...seen].join(' ');
    expect(joined).toContain('Kelp Court');
    expect(joined).toMatch(/4 hydrants/);
    expect(joined).toMatch(/third hydrant/);
  });

  it('works with no beats at all (idle chatter) for every kind', async () => {
    const provider = new TemplateProvider();
    for (const kind of SEGMENT_KINDS) {
      const req = radioReq({ kind, facts: facts({ street: '', district: '' }) });
      expect(validateRadio(await provider.radio(req), req, 'template').ok).toBe(true);
    }
  });

  it('uses distinct speakers: host, caller, newsreader and ad voice', async () => {
    const provider = new TemplateProvider();
    const byKind = async (kind: (typeof SEGMENT_KINDS)[number]) =>
      ((await provider.radio(radioReq({ kind }))) as { lines: { speaker: string; voice: string }[] }).lines;
    expect((await byKind('dj'))[0]).toMatchObject({ speaker: 'Dusty Velour', voice: 'host' });
    expect((await byKind('news'))[0]).toMatchObject({ speaker: 'Priya Monday', voice: 'news' });
    expect((await byKind('ad'))[0]!.voice).toBe('ad');
    expect((await byKind('caller'))[0]!.voice).toBe('caller');
  });
});

describe('TemplateProvider gigs', () => {
  it('produces valid gigs of every type that only reference landmarks from the world', async () => {
    const provider = new TemplateProvider();
    const seenTypes = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const req = gigReq({ seed: 50 + i, type: i % 4 === 0 ? undefined : GIG_TYPES[i % GIG_TYPES.length], world: gigWorld({ gigsDone: i % 15 }) });
      const checked = validateGig(await provider.gig(req), req, 'template', `u${i}`);
      expect(checked.ok, checked.ok ? '' : checked.reason).toBe(true);
      if (checked.ok) {
        seenTypes.add(checked.value.type);
        for (const s of checked.value.steps) expect(req.world.landmarks.some((l) => l.id === s.at)).toBe(true);
      }
    }
    expect(seenTypes.size).toBe(6);
  });

  it('still works in a world with a single landmark, and scales difficulty with gigs done', async () => {
    const provider = new TemplateProvider();
    const tiny = gigWorld({ landmarks: [gigWorld().landmarks[0]!] });
    const req = gigReq({ world: tiny, type: 'smash', seed: 9 });
    expect(validateGig(await provider.gig(req), req, 'template', 'x').ok).toBe(true);

    const easy = (await provider.gig(gigReq({ type: 'smash', seed: 11, world: gigWorld({ gigsDone: 0 }) }))) as { rules: { smashTarget: { count: number } }; payout: number };
    const hard = (await provider.gig(gigReq({ type: 'smash', seed: 11, world: gigWorld({ gigsDone: 12 }) }))) as typeof easy;
    expect(hard.rules.smashTarget.count).toBeGreaterThan(easy.rules.smashTarget.count);
    expect(hard.payout).toBeGreaterThan(easy.payout);
  });

  it('uses the giver from the world info', async () => {
    const provider = new TemplateProvider();
    const spec = (await provider.gig(gigReq({ world: gigWorld({ givers: [{ name: 'Pip Ostrander', style: 'x' }] }) }))) as { giver: string };
    expect(spec.giver).toBe('Pip Ostrander');
  });
});

describe('TemplateProvider NPC', () => {
  it('replies validly for every character and quick reply, with 3 quick replies each', async () => {
    const provider = new TemplateProvider();
    for (const c of NPC_CHARACTERS) {
      expect(c.quickReplies).toHaveLength(3);
      for (const says of [...c.quickReplies, 'hello there', 'you are stupid', 'thanks a lot']) {
        const req = npcReq({ npcId: c.id, persona: c.persona, playerSays: says });
        const checked = validateNpc(await provider.npc(req), 'template');
        expect(checked.ok, checked.ok ? '' : checked.reason).toBe(true);
      }
    }
  });

  it('maps intents to actions: work -> offer_gig, rumors -> tip_off, favour from the cop -> lower_heat', async () => {
    const provider = new TemplateProvider();
    const reply = async (npcId: string, says: string, heat = 2) => {
      const c = NPC_CHARACTERS.find((n) => n.id === npcId)!;
      return (await provider.npc(npcReq({ npcId, persona: c.persona, playerSays: says, context: { heat, cash: 0, gigsDone: 0, district: 'x', recentBeats: [] } }))) as { action: string };
    };
    expect((await reply('saffron', 'Got any work for me?')).action).toBe('offer_gig');
    expect((await reply('pip', 'Heard any rumors?')).action).toBe('tip_off');
    expect((await reply('barnaby', 'Could you look the other way?')).action).toBe('lower_heat');
    expect((await reply('barnaby', 'Could you look the other way?', 0)).action).toBe('none');
    expect((await reply('jinx', 'Can you sweeten the rate?')).action).toBe('refuse');
  });

  it('honours memory: the hydrant guy is recognised, the busted player gets the busted hook', async () => {
    const provider = new TemplateProvider();
    const saffron = NPC_CHARACTERS[0]!;
    const texts: string[] = [];
    for (let seed = 1; seed <= 30; seed++) {
      const req = npcReq({ persona: saffron.persona, seed, memory: [{ t: 1, text: 'you smashed 3 hydrants on Gullwing Ave' }] });
      texts.push(((await provider.npc(req)) as { text: string }).text);
    }
    expect(texts.some((t) => /hydrant/i.test(t))).toBe(true);
    expect(texts.every((t) => !/[{}]/.test(t))).toBe(true);

    const barnaby = NPC_CHARACTERS[2]!;
    const bust: string[] = [];
    for (let seed = 1; seed <= 30; seed++) {
      const req = npcReq({ npcId: 'barnaby', persona: barnaby.persona, seed, memory: [{ t: 2, text: 'you got busted on Noodle Street' }] });
      bust.push(((await provider.npc(req)) as { text: string }).text);
    }
    expect(bust.some((t) => /busted/i.test(t))).toBe(true);
  });

  it('stays valid for an unknown NPC id', async () => {
    const provider = new TemplateProvider();
    expect(validateNpc(await provider.npc(npcReq({ npcId: 'nobody' })), 'template').ok).toBe(true);
  });
});
