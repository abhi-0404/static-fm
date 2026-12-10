/** Last-resort answers, used only if even the template tier throws. They must never fail validation. */
import type { GigSpec } from '../sim/types';
import type { GigRequest, NpcReply, RadioRequest, RadioSegment } from './types';

export function safeRadio(req: RadioRequest): RadioSegment {
  return {
    kind: req.kind,
    lines: [{ speaker: 'Dusty Velour', voice: 'host', text: 'You are listening to STATIC FM, eighty-eight point eight. Stay on the road, mostly.' }],
    source: 'template',
  };
}

export function safeNpc(): NpcReply {
  return { text: 'Not now. Come back later.', mood: 'neutral', action: 'none', source: 'template' };
}

/** A tiny two-step gig over the first landmarks of the request (or intersection 0 if there are none). */
export function safeGig(req: GigRequest): GigSpec {
  const ids = req.world.landmarks.map((l) => l.id);
  const first = ids[0] ?? 'ix:0';
  const second = ids[1] ?? first;
  return {
    id: `safe-${req.seed.toString(36)}`,
    type: 'delivery',
    title: 'Quick Errand',
    giver: req.world.givers[0]?.name ?? 'Anonymous Client',
    brief: 'Take this package across town and do not ask what is inside. It is probably fine.',
    steps: [
      { label: 'Pick up the package', at: first, timeLimit: 120 },
      { label: 'Deliver the package', at: second, timeLimit: 120 },
    ],
    payout: 150,
    rules: {},
    source: 'template',
  };
}
