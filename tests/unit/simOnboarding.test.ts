import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/sim/sim';
import { EMPTY_PROGRESS, nearestNpcLandmark, nextObjective, type OnboardingProgress } from '../../src/ui/objectives';

const p = (patch: Partial<OnboardingProgress>): OnboardingProgress => ({ ...EMPTY_PROGRESS, ...patch });

describe('onboarding objectives', () => {
  it('walks the player through car, contract board and talking', () => {
    expect(nextObjective(p({}))).toBe('car');
    expect(nextObjective(p({ car: true }))).toBe('gig');
    expect(nextObjective(p({ car: true, gigStarted: true }))).toBeNull();
    expect(nextObjective(p({ car: true, gigStarted: true, gigEnded: true }))).toBe('talk');
    expect(nextObjective(p({ car: true, gigStarted: true, gigEnded: true, talked: true }))).toBeNull();
  });

  it('stays silent once dismissed', () => {
    expect(nextObjective(p({ dismissed: true }))).toBeNull();
    expect(nextObjective(p({ car: true, gigStarted: true, gigEnded: true, dismissed: true }))).toBeNull();
  });

  it('marks the nearest character landmark', () => {
    const world = createSim(42).state.world;
    const ids = ['burger_shack', 'skate_park', 'police_hq', 'radio_tower'];
    const from = world.landmarks.find((l) => l.id === 'police_hq')!.pos;
    expect(nearestNpcLandmark(world, from, ids)).toEqual(from);
    expect(nearestNpcLandmark(world, from, ['nowhere'])).toBeNull();
  });
});
