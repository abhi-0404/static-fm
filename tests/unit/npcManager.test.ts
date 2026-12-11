import { describe, expect, it, vi } from 'vitest';
import { AIRouter } from '../../src/ai/router';
import type { NpcReply, NpcRequest } from '../../src/ai/types';
import type { GigDirector } from '../../src/game/gigDirector';
import { HEAT_FAVOUR_COOLDOWN_S, NpcManager, sanitizePlayerText } from '../../src/npc/manager';
import { NPC_CHARACTERS } from '../../src/npc/characters';
import { TemplateProvider } from '../../src/ai/templates';
import { emit, fakeProvider, makeSim } from './aiFakes';

const reply = (action: NpcReply['action'], extra: Partial<NpcReply> = {}): NpcReply => ({ text: 'ok then', mood: 'neutral', action, source: 'remote', ...extra });

function setup(replyFor: (req: NpcRequest) => NpcReply, simOver: Parameters<typeof makeSim>[0] = {}) {
  const sim = makeSim(simOver);
  const requests: NpcRequest[] = [];
  const ai = new AIRouter({
    providers: [fakeProvider('remote', { npc: async (req) => (requests.push(req), replyFor(req)) })],
  });
  const gigs = { requestGig: vi.fn(async () => undefined), boostNextPayout: vi.fn() };
  const npcs = new NpcManager(sim, ai, gigs as unknown as GigDirector);
  return { sim, npcs, gigs, requests };
}

describe('characters', () => {
  it('has four original personas at the required landmarks with 3 quick replies each', () => {
    expect(NPC_CHARACTERS.map((c) => c.landmarkId)).toEqual(['burger_shack', 'skate_park', 'police_hq', 'radio_tower']);
    for (const c of NPC_CHARACTERS) {
      expect(c.quickReplies).toHaveLength(3);
      for (const f of ['name', 'role', 'style', 'secret', 'goal'] as const) expect(c.persona[f].length).toBeGreaterThan(5);
    }
    expect(JSON.stringify(NPC_CHARACTERS)).not.toMatch(/[\u2013\u2014]/);
  });
});

describe('NpcManager basics', () => {
  it('lists the characters and finds the nearest one in range', () => {
    const { sim, npcs } = setup(() => reply('none'), { pos: { x: 12, z: 10 } });
    expect(npcs.list().map((n) => n.id)).toEqual(['saffron', 'jinx', 'barnaby', 'pip']);
    expect(npcs.list()[0]).toMatchObject({ name: 'Saffron Delgado', landmarkId: 'burger_shack' });
    expect(npcs.nearby()?.id).toBe('saffron');
    sim.state.player.pos = { x: 1000, z: 1000 };
    expect(npcs.nearby()).toBeNull();
    sim.state.player.pos = { x: 300, z: 45 };
    expect(npcs.nearby(5)?.id).toBeUndefined();
    expect(npcs.nearby(20)?.id).toBe('jinx');
  });

  it('sanitizes player text: control characters, whitespace, 200 chars', () => {
    expect(sanitizePlayerText('  hi\u0000 there\n\n\tfriend\u0007  ')).toBe('hi there friend');
    expect(sanitizePlayerText('x'.repeat(500))).toHaveLength(200);
  });

  it('sends the sanitized text, persona, memory and context to the AI', async () => {
    const { npcs, requests } = setup(() => reply('none'));
    await npcs.talk('saffron', '  Got any\u0000 work?  ');
    expect(requests[0]).toMatchObject({ npcId: 'saffron', playerSays: 'Got any work?', persona: { name: 'Saffron Delgado' } });
    expect(requests[0]!.context).toMatchObject({ heat: 0, gigsDone: 0, district: 'Old Harbor' });
  });

  it('answers for an unknown NPC without calling the AI', async () => {
    const { npcs, requests } = setup(() => reply('none'));
    expect((await npcs.talk('ghost', 'boo')).action).toBe('none');
    expect(requests).toHaveLength(0);
  });
});

describe('NpcManager memory', () => {
  it('each NPC remembers only what concerns them', () => {
    const { sim, npcs } = setup(() => reply('none'));
    emit(sim, { type: 'chase_ended', t: 5, outcome: 'busted', duration: 20, street: 'Noodle Street' });
    emit(sim, { type: 'gig_completed', t: 8, gigId: 'g', title: 'Hot Take Delivery', payout: 220, bonus: 0, time: 50 });
    emit(sim, { type: 'big_air', t: 9, airTime: 2, street: 'Harbor Road' });
    expect(npcs.memoryOf('barnaby').map((m) => m.text)).toEqual(['you got busted on Noodle Street after a 20 second chase']);
    expect(npcs.memoryOf('saffron').map((m) => m.text)).toEqual(['you finished the gig "Hot Take Delivery" and earned $220']);
    expect(npcs.memoryOf('jinx').map((m) => m.text)).toEqual(['you caught 2 seconds of air on Harbor Road']);
    expect(npcs.memoryOf('pip')).toHaveLength(3);
  });

  it('folds prop smashes into one fact for the intern, and hides internal state', () => {
    const { sim, npcs } = setup(() => reply('none'));
    for (const t of [1, 2, 3]) emit(sim, { type: 'prop_smashed', t, prop: 'hydrant', street: 'Gullwing Ave' });
    expect(npcs.memoryOf('pip').map((m) => m.text)).toEqual(['you smashed 3 hydrants on Gullwing Ave']);
    npcs.memoryOf('pip')[0]!.text = 'tampered';
    expect(npcs.memoryOf('pip')[0]!.text).toContain('hydrants');
  });

  it('stores what the NPC chose to remember and caps the list', async () => {
    const { sim, npcs, requests } = setup(() => reply('none', { remember: 'Player asked about rumors' }));
    for (let i = 0; i < 15; i++) await npcs.talk('pip', 'hello');
    expect(npcs.memoryOf('pip')).toHaveLength(12);
    emit(sim, { type: 'chase_ended', t: 5, outcome: 'escaped', duration: 9, street: 'x' });
    await npcs.talk('pip', 'hello');
    expect(requests.at(-1)!.memory.length).toBeGreaterThan(0);
  });

  it('the real template tier greets a remembered hydrant smasher with a hydrant callback', async () => {
    const sim = makeSim();
    const ai = new AIRouter({ providers: [new TemplateProvider()] });
    const npcs = new NpcManager(sim, ai, { requestGig: async () => undefined, boostNextPayout: () => undefined } as unknown as GigDirector);
    for (const t of [1, 2, 3, 4]) emit(sim, { type: 'prop_smashed', t, prop: 'hydrant', street: 'Gullwing Ave' });
    const texts: string[] = [];
    for (let i = 0; i < 25; i++) texts.push((await npcs.talk('pip', 'hello there')).text);
    expect(texts.some((t) => /hydrant/i.test(t))).toBe(true);
  });
});

describe('NpcManager actions', () => {
  it('offer_gig asks the gig director for a gig from that NPC', async () => {
    const { npcs, gigs } = setup(() => reply('offer_gig'));
    await npcs.talk('saffron', 'work?');
    expect(gigs.requestGig).toHaveBeenCalledWith('Saffron Delgado');
  });

  it('tip_off requests a high-pay gig', async () => {
    const { npcs, gigs } = setup(() => reply('tip_off'));
    await npcs.talk('jinx', 'rumors?');
    expect(gigs.requestGig).toHaveBeenCalledWith('Jinx Calloway', { payoutMultiplier: 1.8 });
  });

  it('discount boosts the next payout by 20 percent', async () => {
    const { npcs, gigs } = setup(() => reply('discount'));
    await npcs.talk('saffron', 'rate?');
    expect(gigs.boostNextPayout).toHaveBeenCalledWith(1.2);
  });

  it('lower_heat drops heat by one star, at most once per two minutes', async () => {
    const { sim, npcs } = setup(() => reply('lower_heat', { text: 'Fine, I looked away.' }), { heat: 3 });
    expect((await npcs.talk('barnaby', 'look away')).action).toBe('lower_heat');
    expect(sim.setHeat).toHaveBeenCalledWith(2);
    sim.state.time += HEAT_FAVOUR_COOLDOWN_S - 1;
    const again = await npcs.talk('barnaby', 'look away again');
    expect(again.action).toBe('refuse');
    expect(again.text).not.toBe('Fine, I looked away.');
    expect(sim.setHeat).toHaveBeenCalledTimes(1);
    sim.state.time += 2;
    expect((await npcs.talk('barnaby', 'please')).action).toBe('lower_heat');
    expect(sim.setHeat).toHaveBeenCalledTimes(2);
    expect(sim.state.player.heat).toBe(1);
  });

  it('lower_heat never goes below zero and does not burn the cooldown when there is no heat', async () => {
    const { sim, npcs } = setup(() => reply('lower_heat'), { heat: 0 });
    await npcs.talk('barnaby', 'look away');
    expect(sim.setHeat).not.toHaveBeenCalled();
    sim.state.player.heat = 0.4;
    await npcs.talk('barnaby', 'look away');
    expect(sim.setHeat).toHaveBeenLastCalledWith(0);
  });

  it('none and refuse have no effect', async () => {
    for (const action of ['none', 'refuse'] as const) {
      const { sim, npcs, gigs } = setup(() => reply(action), { heat: 2 });
      await npcs.talk('saffron', 'hi');
      expect(gigs.requestGig).not.toHaveBeenCalled();
      expect(gigs.boostNextPayout).not.toHaveBeenCalled();
      expect(sim.setHeat).not.toHaveBeenCalled();
    }
  });
});
