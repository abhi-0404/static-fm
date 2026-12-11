import { describe, expect, it } from 'vitest';
import { extraGoalText } from '../../src/ui/hud';
import type { ActiveGig, GigSpec } from '../../src/sim/types';

function active(rules: GigSpec['rules'], smashed = 0): ActiveGig {
  const spec: GigSpec = { id: 'g', type: 'smash', title: 'T', giver: 'G', brief: 'b', steps: [{ label: 'Go', at: 'pier', timeLimit: 0 }], payout: 1, rules, source: 'template' };
  return { spec, stepIndex: 1, stepTime: 0, totalTime: 0, damageAtStart: 0, smashed, status: 'active', phase: 'extra', extraTime: 120 };
}

describe('HUD extra-goal text', () => {
  it('shows smash progress with the prop kind', () => {
    expect(extraGoalText(active({ smashTarget: { kind: 'fruit_stand', count: 3 } }, 1), 0)).toBe('Smash 1/3 fruit stand');
  });

  it('shows the star count for a getaway, singular and plural', () => {
    expect(extraGoalText(active({ loseHeatFrom: 3 }), 2.4)).toBe('Lose the heat (3 stars)');
    expect(extraGoalText(active({ loseHeatFrom: 3 }), 0.5)).toBe('Lose the heat (1 star)');
  });

  it('never says Done while something is pending: smash first, then heat', () => {
    const g = active({ smashTarget: { kind: 'cone', count: 2 }, loseHeatFrom: 2 }, 0);
    expect(extraGoalText(g, 1)).toMatch(/^Smash 0\/2/);
    g.smashed = 2;
    expect(extraGoalText(g, 1)).toMatch(/^Lose the heat/);
  });
});
