/** Tier C NPC chat: classify what the player said, pick a persona line, honour memory. */
import { Rng } from '../../core/rng';
import type { NpcMemoryFact, NpcReply, NpcRequest } from '../types';
import { Picker, fill } from './grammar';
import { linesFor, type Hook, type Intent } from './npcLines';

type Action = NpcReply['action'];
type Mood = NpcReply['mood'];

const INTENT_PATTERNS: [Intent, RegExp][] = [
  ['insult', /\b(stupid|idiot|loser|shut up|hate you|ugly|trash|all talk|scared of me|coward|dumb|useless)\b/i],
  ['heat', /\b(heat|wanted|cops?|police|record|look the other way|look away|forget|clean my|stars?|precinct)\b/i],
  ['gig', /\b(work|job|gig|contract|hire|errand|race|challenge|task|favou?r)\b/i],
  ['discount', /\b(rate|discount|cheaper|sweeten|better pay|bonus|haggle|bigger cut|price)\b/i],
  ['tip', /\b(tip|rumou?rs?|know|heard|secret|hint|news|intel|interesting|word from|what do you know)\b/i],
  ['thanks', /\b(thanks|thank you|cheers|appreciate)\b/i],
];

const HOOK_PATTERNS: [Hook, RegExp][] = [
  ['busted', /\bbusted|arrest/i],
  ['escaped', /\bescaped|shook|got away/i],
  ['failed', /\bfailed|blew/i],
  ['done', /\bcompleted|finished|delivered/i],
  ['props', /\bsmash|flatten|hydrant|mailbox|bench|fruit stand/i],
  ['air', /\bair\b|jump|launch/i],
  ['stolen', /\bstole|stolen|took a|borrowed/i],
];

/** Intent of a free-text message or quick reply. */
export function classifyIntent(text: string): Intent {
  for (const [intent, re] of INTENT_PATTERNS) if (re.test(text)) return intent;
  return 'greet';
}

/** The memory fact (newest first) that matches the strongest hook, if any. */
export function findHook(memory: NpcMemoryFact[]): { hook: Hook; fact: string } | undefined {
  const newestFirst = [...memory].sort((a, b) => b.t - a.t);
  for (const [hook, re] of HOOK_PATTERNS) {
    const hit = newestFirst.find((m) => re.test(m.text));
    if (hit) return { hook, fact: hit.text.replace(/[.!?]+$/, '') };
  }
  return undefined;
}

const MOOD: Record<Intent, Mood> = { greet: 'friendly', gig: 'friendly', discount: 'amused', heat: 'neutral', tip: 'amused', insult: 'annoyed', thanks: 'friendly' };
const REMEMBER: Partial<Record<Intent, string>> = {
  gig: 'The player asked me for work',
  discount: 'The player tried to haggle',
  heat: 'The player asked me to look the other way',
  tip: 'The player asked for rumors',
  insult: 'The player was rude to me',
};

/** Which verb the NPC takes, given what was asked and what it remembers. Policy lives here, effects live in the manager. */
function decide(npcId: string, intent: Intent, req: NpcRequest): Action {
  const bad = req.memory.filter((m) => /busted|failed|rude/i.test(m.text)).length;
  switch (intent) {
    case 'gig':
      return 'offer_gig';
    case 'discount':
      return npcId === 'saffron' || npcId === 'pip' || npcId === 'barnaby' ? (bad >= 3 ? 'refuse' : 'discount') : 'refuse';
    case 'heat':
      if (npcId === 'barnaby') return req.context.heat <= 0 ? 'none' : bad >= 4 ? 'refuse' : 'lower_heat';
      return npcId === 'pip' || npcId === 'jinx' ? 'none' : 'refuse';
    case 'tip':
      return 'tip_off';
    case 'insult':
      return 'none';
    default:
      return 'none';
  }
}

/** Stateful (for the no-repeat memory) generator of NPC replies. */
export class NpcGrammar {
  private readonly picker = new Picker();

  generate(req: NpcRequest): NpcReply {
    const rng = new Rng(req.seed);
    const lines = linesFor(req.npcId);
    const intent = classifyIntent(req.playerSays);
    const action = decide(req.npcId, intent, req);
    const refused = action === 'refuse';
    const pool = refused ? lines.refuse : lines.intents[intent];
    const body = this.picker.line(`npc:${req.npcId}:${refused ? 'refuse' : intent}`, pool, rng, {}) ?? lines.refuse[0] ?? 'Hello.';
    const found = findHook(req.memory);
    const hook = found && rng.chance(0.75)
      ? this.picker.pick(`npc:${req.npcId}:hook:${found.hook}`, lines.hooks[found.hook], rng, { fact: found.fact })
      : undefined;
    const regular = hook === undefined && req.memory.length >= 5 && rng.chance(0.4)
      ? this.picker.line(`npc:${req.npcId}:hook:regular`, lines.hooks.regular, rng, {})
      : undefined;
    const prefix = hook !== undefined ? fill(hook, { fact: found!.fact }) : regular;
    const text = [prefix, body].filter(Boolean).join(' ');
    return {
      text: text.length > 300 ? `${text.slice(0, 296).trimEnd()}...` : text,
      mood: refused ? 'neutral' : MOOD[intent],
      action,
      remember: REMEMBER[intent],
      source: 'template',
    };
  }
}
