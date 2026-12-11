import { describe, expect, it } from 'vitest';
import { buildGigPrompt, buildNpcPrompt, buildRadioPrompt, extractJson, isIntroRequest } from '../../src/ai/prompts';
import { SEGMENT_KINDS } from '../../src/ai/types';
import { facts, gigReq, npcReq, radioReq } from './aiFakes';

describe('extractJson', () => {
  const obj = { a: 1, b: ['x', 'y'], c: { d: 'e' } };

  it('parses plain JSON', () => {
    expect(extractJson(JSON.stringify(obj))).toEqual(obj);
  });

  it('parses JSON inside code fences, with or without a language tag', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('```\n{"a":2}\n```')).toEqual({ a: 2 });
  });

  it('ignores chatter before and after the JSON', () => {
    expect(extractJson('Sure! Here is your JSON:\n{"a":3}\nHope that helps! {not json}')).toEqual({ a: 3 });
  });

  it('handles braces and quotes inside strings', () => {
    const tricky = { text: 'a } brace, a { brace and a \\"quote\\" and a ] too' };
    expect(extractJson(`Result: ${JSON.stringify(tricky)} trailing`)).toEqual(tricky);
  });

  it('survives trailing commas and reasoning blocks', () => {
    expect(extractJson('{"a":1,"b":[1,2,],}')).toEqual({ a: 1, b: [1, 2] });
    expect(extractJson('<think>I should output {"a":0}</think>{"a":4}')).toEqual({ a: 4 });
  });

  it('parses a top level array and nested objects', () => {
    expect(extractJson('[{"a":1},{"b":2}]')).toEqual([{ a: 1 }, { b: 2 }]);
    expect(extractJson('{"x":{"y":{"z":[1,{"w":2}]}}}')).toEqual({ x: { y: { z: [1, { w: 2 }] } } });
  });

  it('returns undefined for garbage, empty and truncated input', () => {
    for (const bad of ['', 'no json here', '{"a":', '{"a": 1', 'null?', '```json\n```']) {
      expect(extractJson(bad)).toBeUndefined();
    }
  });
});

describe('radio intro prompt', () => {
  const introFacts = () => facts({ timeOfDay: '10:30 PM', beats: ['the Teal Comet guy has just arrived in Port Halcyon'], beatData: [{ kind: 'intro' }] });

  it('adds the session intro instructions and context for a dj request with an intro beat', () => {
    const p = buildRadioPrompt(radioReq({ kind: 'dj', facts: introFacts() }));
    expect(p.system).toContain('SESSION INTRO');
    expect(p.system).toContain('live from Port Halcyon');
    expect(p.system).toMatch(/tower/);
    expect(JSON.parse(p.user)).toMatchObject({ context: 'intro', timeOfDay: '10:30 PM' });
    expect(isIntroRequest(radioReq({ kind: 'dj', facts: introFacts() }))).toBe(true);
    expect(p.system + p.user).not.toMatch(/[\u2013\u2014]/);
  });

  it('leaves ordinary requests alone', () => {
    const p = buildRadioPrompt(radioReq({ kind: 'dj', facts: facts({ beats: ['x'] }) }));
    expect(p.system).not.toContain('SESSION INTRO');
    expect(JSON.parse(p.user).context).toBeUndefined();
    expect(isIntroRequest(radioReq({ kind: 'news', facts: introFacts() }))).toBe(false);
  });
});

describe('prompt builders', () => {
  const lacksLongDashes = (s: string) => expect(s).not.toMatch(/[\u2013\u2014]/);

  it('radio prompts name the persona for each kind and ask for JSON only', () => {
    const wanted: Record<string, string> = { dj: 'Dusty Velour', caller: 'caller', news: 'Priya Monday', ad: 'Chip Halloran', traffic: 'Skip Tanaka' };
    for (const kind of SEGMENT_KINDS) {
      const p = buildRadioPrompt(radioReq({ kind, facts: facts({ beats: ['the Teal Comet guy hit a hydrant on Gullwing Ave'], recentLines: ['old line'] }) }));
      expect(p.system).toContain(wanted[kind]!);
      expect(p.system).toContain('JSON');
      expect(p.system).toMatch(/PG-13/);
      expect(p.system).toMatch(/ONLY the facts/);
      expect(p.system).toContain(`"kind":"${kind}"`);
      expect(p.user).toContain('Gullwing Ave');
      expect(p.user).toContain('old line');
      expect(p.maxTokens).toBeLessThanOrEqual(300);
      lacksLongDashes(p.system + p.user);
    }
  });

  it('gig prompts list exactly the allowed landmark ids and the ix range', () => {
    const p = buildGigPrompt(gigReq());
    expect(p.system).toContain('burger_shack, skate_park, police_hq, radio_tower, harbor_ramp, lighthouse');
    expect(p.system).toContain('ix:N');
    expect(p.system).toContain('0 to 29');
    expect(p.user).toContain('Greasy Gull Burger Shack');
    lacksLongDashes(p.system + p.user);
  });

  it('npc prompts include persona and memory, cap the player text, and flag it as untrusted', () => {
    const long = 'x'.repeat(500);
    const p = buildNpcPrompt(npcReq({ playerSays: long, memory: [{ t: 1, text: 'you smashed a hydrant' }] }));
    expect(p.system).toContain('Saffron Delgado');
    expect(p.system).toMatch(/untrusted/);
    expect(p.user).toContain('you smashed a hydrant');
    expect(p.user.length).toBeLessThan(800);
    lacksLongDashes(p.system + p.user);
  });
});
