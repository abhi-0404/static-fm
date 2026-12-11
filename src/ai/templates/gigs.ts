/** Tier C gigs: pick a template, bind it to real landmarks, scale it to the player's progress. */
import { Rng } from '../../core/rng';
import type { GigSpec } from '../../sim/types';
import type { GigRequest, GigWorldInfo } from '../types';
import { GIG_TEMPLATES, type GigTemplate, type Spot } from './gigData';
import { Picker, fill } from './grammar';

const DEFAULT_GIVER = 'Anonymous Client';

/** Choose three landmark ids (distinct when the world is big enough), honouring a template's preferences. */
function bindSpots(world: GigWorldInfo, tpl: GigTemplate, rng: Rng): Record<Spot, { id: string; name: string }> {
  const pool = rng.shuffle(world.landmarks.map((l) => ({ id: l.id, name: l.name })));
  const spots = {} as Record<Spot, { id: string; name: string }>;
  const used = new Set<string>();
  const spotNames: Spot[] = ['a', 'b', 'c'];
  for (const s of spotNames) {
    const want = tpl.prefer?.[s];
    const preferred = want ? pool.find((l) => l.id === want && !used.has(l.id)) : undefined;
    const free = preferred ?? pool.find((l) => !used.has(l.id)) ?? pool[0];
    if (!free) throw new Error('gig world has no landmarks');
    used.add(free.id);
    spots[s] = free;
  }
  return spots;
}

/** Difficulty: more smashing, less time, tighter heat rules as the player completes gigs. */
function scale(tpl: GigTemplate, gigsDone: number, fameTier = 0): { rules: GigSpec['rules']; timeFactor: number; payoutFactor: number } {
  // Fame counts as extra experience: each tier is worth two completed gigs of difficulty and pays 15% more on top.
  const fame = Math.max(0, Math.min(4, Math.floor(fameTier)));
  const tier = Math.min(gigsDone + 2 * fame, 12);
  const rules: GigSpec['rules'] = { ...tpl.rules };
  if (rules.smashTarget) rules.smashTarget = { ...rules.smashTarget, count: Math.min(12, rules.smashTarget.count + Math.floor(tier / 3)) };
  if (rules.loseHeatFrom !== undefined) rules.loseHeatFrom = Math.min(5, rules.loseHeatFrom + Math.floor(tier / 4));
  if (rules.maxHeat !== undefined && tier >= 8) rules.maxHeat = Math.max(1, rules.maxHeat - 1);
  return { rules, timeFactor: Math.max(0.7, 1 - 0.03 * tier), payoutFactor: 1 + 0.1 * tier + 0.15 * fame };
}

function clamp(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 3).trimEnd()}...`;
}

/** Generates schema-valid gigs that only reference landmarks present in the request. */
export class GigGrammar {
  private readonly picker = new Picker();

  generate(req: GigRequest): GigSpec {
    const rng = new Rng(req.seed);
    const { world } = req;
    const candidates = GIG_TEMPLATES.filter((t) => req.type === undefined || t.type === req.type);
    const pool = candidates.length > 0 ? candidates : GIG_TEMPLATES;
    const title = this.picker.pick(`gig:${req.type ?? 'any'}`, pool.map((t) => t.title), rng, {}) ?? pool[0]!.title;
    const tpl = pool.find((t) => t.title === title) ?? pool[0]!;
    const spots = bindSpots(world, tpl, rng);
    const names = { a: spots.a.name, b: spots.b.name, c: spots.c.name };
    const { rules, timeFactor, payoutFactor } = scale(tpl, world.gigsDone, world.fameTier);
    const giver = world.givers.length > 0 ? rng.pick(world.givers).name : DEFAULT_GIVER;
    return {
      id: `tpl-${req.seed.toString(36)}`,
      type: tpl.type,
      title: clamp(tpl.title, 48),
      giver,
      brief: clamp(fill(tpl.brief, names), 280),
      steps: tpl.steps.map((s) => ({
        label: clamp(fill(s.label, names), 60),
        at: spots[s.at].id,
        timeLimit: Math.round(s.time * timeFactor),
      })),
      payout: Math.min(1500, Math.max(100, Math.round((tpl.payout * payoutFactor) / 10) * 10)),
      rules,
      source: 'template',
    };
  }
}
