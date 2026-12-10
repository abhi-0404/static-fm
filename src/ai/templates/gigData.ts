/**
 * Gig templates for the template tier. {a} {b} {c} are landmark names picked from the world info,
 * so a template can never point at a place that does not exist. Times are base seconds per step.
 */
import type { GigSpec } from '../../sim/types';

export type Spot = 'a' | 'b' | 'c';

export interface GigTemplate {
  type: GigSpec['type'];
  title: string;
  brief: string;
  steps: { label: string; at: Spot; time: number }[];
  payout: number;
  /** Rules before difficulty scaling. */
  rules: GigSpec['rules'];
  /** Landmark ids to prefer for a spot when the world has them (flavour only). */
  prefer?: Partial<Record<Spot, string>>;
}

export const GIG_TEMPLATES: readonly GigTemplate[] = [
  {
    type: 'delivery',
    title: 'Hot Take Delivery',
    brief: 'Forty burgers, one box, zero dents. The customer at {b} claims to be "allergic to bumps". Pick up at {a}, deliver it all in one piece.',
    steps: [
      { label: 'Grab the burger box at {a}', at: 'a', time: 90 },
      { label: 'Deliver it to {b} without a dent', at: 'b', time: 120 },
    ],
    payout: 220,
    rules: { noDamage: true },
    prefer: { a: 'burger_shack' },
  },
  {
    type: 'delivery',
    title: 'The Sealed Envelope',
    brief: 'An envelope at {a} needs to get to {b}. Do not open it, do not shake it, and do not ask why it hums. The client was very clear about the humming.',
    steps: [
      { label: 'Collect the humming envelope at {a}', at: 'a', time: 80 },
      { label: 'Hand it over at {b}', at: 'b', time: 110 },
    ],
    payout: 260,
    rules: { maxHeat: 2 },
  },
  {
    type: 'delivery',
    title: 'Fragile: Alive',
    brief: 'A crate marked "FRAGILE, ALIVE" is waiting at {a}. It needs to reach {b} before it hatches, wakes up, or files a complaint.',
    steps: [
      { label: 'Pick up the live crate at {a}', at: 'a', time: 90 },
      { label: 'Deliver the crate to {b}', at: 'b', time: 100 },
    ],
    payout: 240,
    rules: { noDamage: true, maxHeat: 3 },
  },
  {
    type: 'pickup',
    title: 'Walk-In Wednesday',
    brief: 'A man in a rented tuxedo is standing at {a} holding an invitation to nothing. Get him to {b} and do not tell him it is a Thursday.',
    steps: [
      { label: 'Pick up the tuxedo man at {a}', at: 'a', time: 90 },
      { label: 'Drop him at {b}', at: 'b', time: 110 },
    ],
    payout: 200,
    rules: { maxHeat: 3 },
  },
  {
    type: 'pickup',
    title: 'Aunt Rosalind Returns',
    brief: 'Aunt Rosalind is at {a} and has opinions about your driving. Collect her, deliver her to {b}, and do not run a single light. She is counting.',
    steps: [
      { label: 'Collect Aunt Rosalind at {a}', at: 'a', time: 100 },
      { label: 'Drop Aunt Rosalind at {b}', at: 'b', time: 120 },
    ],
    payout: 280,
    rules: { noDamage: true, maxHeat: 1 },
  },
  {
    type: 'pickup',
    title: 'The Band Needs a Ride',
    brief: 'A band called Mild Concern lost their van. Grab the drummer at {a}, the singer at {b}, then get everyone to {c}. The drummer is, in his words, "already late".',
    steps: [
      { label: 'Find the drummer at {a}', at: 'a', time: 90 },
      { label: 'Pick up the singer at {b}', at: 'b', time: 90 },
      { label: 'Haul the band to {c}', at: 'c', time: 100 },
    ],
    payout: 340,
    rules: {},
  },
  {
    type: 'getaway',
    title: 'Quiet Exit',
    brief: 'A friend "borrowed" a thing at {a}. You are the quiet exit. Pick them up and lose the cops before reaching {b}. Quiet is a relative word.',
    steps: [
      { label: 'Get to the pickup at {a}', at: 'a', time: 80 },
      { label: 'Lose the cops and reach {b}', at: 'b', time: 150 },
    ],
    payout: 360,
    rules: { loseHeatFrom: 2 },
  },
  {
    type: 'getaway',
    title: 'Back Door Special',
    brief: 'The client left through the back door at {a} with a briefcase and a heat level. Get them clear of the law and safely to {b}. Do not look in the briefcase.',
    steps: [
      { label: 'Meet the client at {a}', at: 'a', time: 80 },
      { label: 'Shake the heat and reach {b}', at: 'b', time: 160 },
    ],
    payout: 420,
    rules: { loseHeatFrom: 3 },
  },
  {
    type: 'getaway',
    title: 'The Long Way Home',
    brief: 'Start at {a}, swing past {b}, and finish at {c}, and somewhere in between convince the entire police department you are a fine citizen. Hard mode: they are already awake.',
    steps: [
      { label: 'Start at {a}', at: 'a', time: 70 },
      { label: 'Swing past {b}', at: 'b', time: 90 },
      { label: 'Reach {c} with no stars', at: 'c', time: 140 },
    ],
    payout: 460,
    rules: { loseHeatFrom: 2 },
  },
  {
    type: 'smash',
    title: 'Hydrant Season',
    brief: 'Nobody knows why, but the client wants hydrants flattened near {a}. "Public safety audit", he says, sweating. Do it with the enthusiasm of a free spirit.',
    steps: [{ label: 'Flatten the hydrants around {a}', at: 'a', time: 150 }],
    payout: 300,
    rules: { smashTarget: { kind: 'hydrant', count: 5 } },
  },
  {
    type: 'smash',
    title: 'Mailbox Madness',
    brief: 'The postmaster owes a man a favor, and the man wants mailboxes in pieces near {a}. Bring the confetti. The postmaster will pay for the confetti.',
    steps: [{ label: 'Wreck the mailboxes near {a}', at: 'a', time: 140 }],
    payout: 280,
    rules: { smashTarget: { kind: 'mailbox', count: 6 } },
  },
  {
    type: 'smash',
    title: 'Fruit Stand Reckoning',
    brief: 'There is a feud between two fruit sellers, and it involves a stand near {a}. Your job is to settle it with a car. The fruit has no comment.',
    steps: [{ label: 'Take out the fruit stands near {a}', at: 'a', time: 130 }],
    payout: 320,
    rules: { smashTarget: { kind: 'fruit_stand', count: 3 } },
  },
  {
    type: 'smash',
    title: 'Bench Press',
    brief: 'The city is "reducing seating" and you are the committee. Hit the benches around {a} until the park is a standing-only venue.',
    steps: [{ label: 'Remove benches around {a}', at: 'a', time: 130 }],
    payout: 290,
    rules: { smashTarget: { kind: 'bench', count: 4 }, maxHeat: 4 },
  },
  {
    type: 'tour',
    title: 'Questionable Landmarks Tour',
    brief: 'A tour group paid for the "uncomfortable highlights of Port Halcyon". Stop at {a}, then {b}, then {c}. Narrate as little as possible.',
    steps: [
      { label: 'First stop: {a}', at: 'a', time: 110 },
      { label: 'Second stop: {b}', at: 'b', time: 110 },
      { label: 'Final stop: {c}', at: 'c', time: 110 },
    ],
    payout: 300,
    rules: { maxHeat: 2 },
  },
  {
    type: 'tour',
    title: 'Sunset Sightseeing',
    brief: 'A couple celebrating their anniversary wants the "scenic route": {a}, then {b}, with a final romantic pause at {c}. Do not mention the hydrant.',
    steps: [
      { label: 'Start at {a}', at: 'a', time: 100 },
      { label: 'Scenic stop at {b}', at: 'b', time: 100 },
      { label: 'Romantic pause at {c}', at: 'c', time: 100 },
    ],
    payout: 330,
    rules: { noDamage: true, maxHeat: 1 },
  },
  {
    type: 'tour',
    title: 'Radio Pilgrimage',
    brief: 'A superfan wants to see where it all happens: {a}, then {b}, then the broadcast hill at {c}. He will be wearing a hat that says "88.8".',
    steps: [
      { label: 'Pilgrimage start at {a}', at: 'a', time: 100 },
      { label: 'Detour to {b}', at: 'b', time: 100 },
      { label: 'Salute the tower at {c}', at: 'c', time: 110 },
    ],
    payout: 310,
    rules: { maxHeat: 3 },
    prefer: { c: 'radio_tower' },
  },
  {
    type: 'race',
    title: 'Skate Park Showdown',
    brief: 'A teenager named Jinx says you cannot get from {a} to {b} faster than he can on a board. Prove him wrong. Cops make it unfair for him, not you.',
    steps: [
      { label: 'Line up at {a}', at: 'a', time: 60 },
      { label: 'Beat Jinx to {b}', at: 'b', time: 75 },
    ],
    payout: 380,
    rules: { maxHeat: 1 },
    prefer: { a: 'skate_park' },
  },
  {
    type: 'race',
    title: 'Beat the Clock',
    brief: 'Make {a}, then {b}, then {c}, with the clock on your back and an uncle named Sal laying bets. Late means Sal pays for lunch, and he is already hungry.',
    steps: [
      { label: 'Checkpoint at {a}', at: 'a', time: 70 },
      { label: 'Checkpoint at {b}', at: 'b', time: 70 },
      { label: 'Finish at {c}', at: 'c', time: 80 },
    ],
    payout: 440,
    rules: { maxHeat: 2 },
  },
  {
    type: 'race',
    title: 'Midnight Sprint',
    brief: 'Pizza boxes are going cold at {b} and it is your fault. Leave {a} and get there before the cheese files for divorce.',
    steps: [
      { label: 'Burn rubber from {a}', at: 'a', time: 50 },
      { label: 'Arrive at {b} before the cheese turns', at: 'b', time: 80 },
    ],
    payout: 360,
    rules: { maxHeat: 2, noDamage: true },
  },
];
