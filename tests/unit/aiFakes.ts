/** Shared fakes for the AI, radio and NPC tests: a minimal SimApi, request builders, and event helpers. */
import { vi } from 'vitest';
import type { AIProvider, BeatData, GigRequest, GigWorldInfo, NpcRequest, RadioFacts, RadioRequest } from '../../src/ai/types';
import { EventBus, type GameEvent } from '../../src/core/events';
import type { GigSpec, SimApi } from '../../src/sim/types';

export const LANDMARKS = [
  { id: 'burger_shack', name: 'Greasy Gull Burger Shack', blurb: 'Fryer oil and secrets', zone: 'docks', pos: { x: 10, z: 10 }, radius: 6 },
  { id: 'skate_park', name: 'Ramp Rats Skate Park', blurb: 'Concrete and bad ideas', zone: 'beach', pos: { x: 300, z: 20 }, radius: 10 },
  { id: 'police_hq', name: 'Halcyon Police HQ', blurb: 'Donut-free zone', zone: 'downtown', pos: { x: -200, z: 150 }, radius: 12 },
  { id: 'radio_tower', name: 'STATIC FM Tower', blurb: 'Where the voices live', zone: 'hills', pos: { x: 0, z: -300 }, radius: 8 },
  { id: 'harbor_ramp', name: 'Harbor Ramp', blurb: 'Gravity optional', zone: 'docks', pos: { x: 120, z: 220 }, radius: 8 },
  { id: 'lighthouse', name: 'Old Lighthouse', blurb: 'Judging you', zone: 'old_town', pos: { x: -300, z: -100 }, radius: 8 },
];

export interface FakeSim extends SimApi {
  offers: GigSpec[];
  setHeat: SimApi['setHeat'] & ReturnType<typeof vi.fn>;
  addOffer: SimApi['addOffer'] & ReturnType<typeof vi.fn>;
}

/** A SimApi with just the parts the AI-side code touches. Time is advanced by the test. */
export function makeSim(over: { time?: number; heat?: number; pos?: { x: number; z: number }; gigsDone?: number } = {}): FakeSim {
  const events = new EventBus();
  const offers: GigSpec[] = [];
  const state = {
    time: over.time ?? 0,
    tick: 0,
    world: { seed: 42, landmarks: LANDMARKS, intersections: Array.from({ length: 30 }, (_, i) => ({ x: i, z: i })) },
    player: { pos: over.pos ?? { x: 0, z: 0 }, heat: over.heat ?? 0, cash: 500, mode: 'vehicle' },
    gig: null as unknown,
    offers,
    stats: { gigsDone: over.gigsDone ?? 0 },
    street: 'Gullwing Ave',
    district: 'Old Harbor',
  };
  const sim = {
    state,
    events,
    offers,
    step: vi.fn(),
    addOffer: vi.fn((s: GigSpec) => void offers.push(s)),
    startGig: vi.fn(() => true),
    abandonGig: vi.fn(),
    resolveTarget: vi.fn(() => ({ x: 0, z: 0 })),
    teleport: vi.fn(),
    setHeat: vi.fn((h: number) => void (state.player.heat = h)),
  };
  return sim as unknown as FakeSim;
}

export const gigWorld = (over: Partial<GigWorldInfo> = {}): GigWorldInfo => ({
  landmarks: LANDMARKS.map(({ id, name, blurb, zone }) => ({ id, name, blurb, zone })),
  givers: [{ name: 'Saffron Delgado', style: 'warm' }],
  playerHeat: 0,
  playerCash: 100,
  gigsDone: 0,
  intersectionCount: 30,
  ...over,
});

export const gigReq = (over: Partial<GigRequest> = {}): GigRequest => ({ world: gigWorld(), seed: 1, ...over });

export const facts = (over: Partial<RadioFacts> = {}): RadioFacts => ({
  beats: [],
  callbacks: [],
  heat: 1,
  cash: 500,
  district: 'Old Harbor',
  street: 'Gullwing Ave',
  timeOfDay: '11:15 PM',
  playerAlias: 'the Teal Comet guy',
  recentLines: [],
  ...over,
});

export const radioReq = (over: Partial<RadioRequest> = {}): RadioRequest => ({ kind: 'dj', facts: facts(), seed: 7, ...over });

export function npcReq(over: Partial<NpcRequest> = {}): NpcRequest {
  return {
    npcId: 'saffron',
    persona: { name: 'Saffron Delgado', role: 'Fixer', style: 'warm', secret: 's', goal: 'g' },
    memory: [],
    playerSays: 'Got any work for me?',
    context: { heat: 0, cash: 100, gigsDone: 0, district: 'Old Harbor', recentBeats: [] },
    seed: 5,
    ...over,
  };
}

/** A provider whose three methods are the given functions (default: always rejects). */
export function fakeProvider(tier: AIProvider['tier'], impl: Partial<Pick<AIProvider, 'radio' | 'gig' | 'npc' | 'available'>> = {}): AIProvider {
  const reject = (): Promise<unknown> => Promise.reject(new Error(`${tier} down`));
  return { tier, available: () => true, radio: reject, gig: reject, npc: reject, ...impl };
}

/** One beat of every kind, for variety tests. */
export function sampleBeat(i: number): { text: string; data: BeatData } {
  const streets = ['Gullwing Ave', 'Noodle Street', 'Harbor Road', 'Tide Lane', 'Kelp Court'];
  const street = streets[i % streets.length]!;
  const options: BeatData[] = [
    { kind: 'busted', street, seconds: 20 + (i % 40) },
    { kind: 'escaped', street, seconds: 15 + (i % 30) },
    { kind: 'crash_cop', street, kmh: 40 + (i % 60) },
    { kind: 'crash_car', street, kmh: 30 + (i % 50) },
    { kind: 'crash_building', street, kmh: 50 + (i % 40) },
    { kind: 'crash_wall', street, kmh: 25 + (i % 30) },
    { kind: 'big_air', street, seconds: 1 + (i % 30) / 10 },
    { kind: 'props', street, thing: ['hydrant', 'mailbox', 'bench', 'fruit stand', 'cone'][i % 5], count: 1 + (i % 6), nth: 1 + (i % 5) },
    { kind: 'near_miss', street, kmh: 60 + (i % 50), count: 1 + (i % 4) },
    { kind: 'speeding', street, kmh: 90 + (i % 80) },
    { kind: 'car_stolen', street, model: ['Vesta Comet', 'Brisk Taxi', 'Dune Wagon'][i % 3], color: ['teal', 'red', 'yellow'][i % 3] },
    { kind: 'landmark', place: LANDMARKS[i % LANDMARKS.length]!.name },
    { kind: 'district', district: ['Old Harbor', 'Downtown', 'The Flats'][i % 3] },
    { kind: 'gig_done', title: ['Hot Take Delivery', 'Quiet Exit'][i % 2], amount: 200 + (i % 9) * 40 },
    { kind: 'gig_failed', title: 'Beat the Clock' },
    { kind: 'gig_started', title: 'Midnight Sprint' },
    { kind: 'heat_up', street, heat: 3 + (i % 3) },
  ];
  const data = options[i % options.length]!;
  return { text: `the Teal Comet guy did a ${data.kind} thing on ${street}`, data };
}

/** Emit an event at sim time `t`. */
export function emit(sim: SimApi, e: GameEvent): void {
  sim.state.time = Math.max(sim.state.time, e.t);
  sim.events.emit(e);
}

export const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
