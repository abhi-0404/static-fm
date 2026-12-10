/**
 * NpcManager: who is where, what they remember, and what their words are allowed to DO.
 * An NPC reply carries an action verb; this class is the only place that turns verbs into game effects,
 * with limits, so neither a model nor a template can break the economy.
 */
import type { AIRouter } from '../ai/router';
import type { NpcMemoryFact, NpcReply, NpcRequest } from '../ai/types';
import { Rng, hashString } from '../core/rng';
import type { GameEvent } from '../core/events';
import type { GigDirector } from '../game/gigDirector';
import { beatFromEvent, phrase } from '../radio/beats';
import type { SimApi } from '../sim/types';
import { NPC_CHARACTERS, characterById, type NpcCharacter } from './characters';
import { NpcMemory, memoryLine } from './memory';

export interface NpcInfo {
  id: string;
  name: string;
  role: string;
  landmarkId: string;
  quickReplies: string[];
}

/** One heat favour per two minutes of sim time. */
export const HEAT_FAVOUR_COOLDOWN_S = 120;
const DISCOUNT_MULTIPLIER = 1.2;
const TIP_OFF_MULTIPLIER = 1.8;
const MAX_SAYS = 200;
const NEARBY_DEFAULT_M = 12;
const REPEAT_REFUSAL = 'I already stuck my neck out for you. Give it a couple of minutes.';

/** Trim, drop control characters and collapse whitespace; player text is untrusted. */
export function sanitizePlayerText(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_SAYS);
}

const toInfo = (c: NpcCharacter): NpcInfo => ({
  id: c.id,
  name: c.persona.name,
  role: c.persona.role,
  landmarkId: c.landmarkId,
  quickReplies: [...c.quickReplies],
});

export class NpcManager {
  private readonly memories = new Map<string, NpcMemory>(NPC_CHARACTERS.map((c) => [c.id, new NpcMemory()]));
  private readonly recentBeats: string[] = [];
  private readonly rng: Rng;
  private lastHeatFavourAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly sim: SimApi, private readonly ai: AIRouter, private readonly gigs: GigDirector) {
    this.rng = new Rng(hashString(`npc:${sim.state.world.seed}`));
    sim.events.onAny((e) => this.observe(e));
  }

  list(): NpcInfo[] {
    return NPC_CHARACTERS.map(toInfo);
  }

  /** The closest character within talking distance of the player, or null. */
  nearby(maxDist = NEARBY_DEFAULT_M): NpcInfo | null {
    const p = this.sim.state.player.pos;
    let best: { c: NpcCharacter; d: number } | null = null;
    for (const c of NPC_CHARACTERS) {
      const lm = this.sim.state.world.landmarks.find((l) => l.id === c.landmarkId);
      if (!lm) continue;
      const d = Math.hypot(lm.pos.x - p.x, lm.pos.z - p.z) - lm.radius;
      if (d <= maxDist && (!best || d < best.d)) best = { c, d };
    }
    return best ? toInfo(best.c) : null;
  }

  memoryOf(npcId: string): NpcMemoryFact[] {
    return this.memories.get(npcId)?.all() ?? [];
  }

  /** Say something (free text or a quick reply) and get the answer, with its game effect already applied. */
  async talk(npcId: string, says: string): Promise<NpcReply> {
    const npc = characterById(npcId);
    if (!npc) return { text: 'Nobody answers.', mood: 'neutral', action: 'none', source: 'template' };
    const text = sanitizePlayerText(says);
    const s = this.sim.state;
    const req: NpcRequest = {
      npcId,
      persona: npc.persona,
      memory: this.memoryOf(npcId),
      playerSays: text,
      context: { heat: s.player.heat, cash: s.player.cash, gigsDone: s.stats.gigsDone, district: s.district, recentBeats: [...this.recentBeats] },
      seed: this.rng.int(1, 0x7fffffff),
    };
    const reply = await this.ai.npc(req);
    const applied = await this.applyAction(npc, reply);
    const memory = this.memories.get(npcId)!;
    if (applied.remember) memory.add(s.time, applied.remember);
    return applied;
  }

  private async applyAction(npc: NpcCharacter, reply: NpcReply): Promise<NpcReply> {
    const name = npc.persona.name;
    switch (reply.action) {
      case 'offer_gig':
        await this.gigs.requestGig(name);
        return reply;
      case 'tip_off':
        await this.gigs.requestGig(name, { payoutMultiplier: TIP_OFF_MULTIPLIER });
        return reply;
      case 'discount':
        this.gigs.boostNextPayout(DISCOUNT_MULTIPLIER);
        return reply;
      case 'lower_heat':
        return this.lowerHeat(reply);
      default:
        return reply;
    }
  }

  private lowerHeat(reply: NpcReply): NpcReply {
    const s = this.sim.state;
    if (s.time - this.lastHeatFavourAt < HEAT_FAVOUR_COOLDOWN_S) {
      return { ...reply, action: 'refuse', mood: 'neutral', text: REPEAT_REFUSAL };
    }
    if (s.player.heat > 0) {
      this.sim.setHeat(Math.max(0, s.player.heat - 1));
      this.lastHeatFavourAt = s.time;
    }
    return reply;
  }

  /** Watch the game and let each character remember what concerns them. */
  private observe(e: GameEvent): void {
    const beat = beatFromEvent(e);
    if (beat) {
      this.recentBeats.push(phrase(beat.data, 'the player'));
      if (this.recentBeats.length > 4) this.recentBeats.shift();
    }
    for (const c of NPC_CHARACTERS) {
      const memory = this.memories.get(c.id)!;
      if (e.type === 'prop_smashed') {
        if (c.id === 'pip') memory.addProp(e.t, e.prop.replace('_', ' '), e.street);
        continue;
      }
      const line = memoryLine(c.id, e);
      if (line) memory.add(e.t, line);
    }
  }
}
