/** Skip Tanaka, "Eye in the Sky" traffic reporter, who is mostly just in a rented helicopter. */
import type { BeatKind } from '../types';

export const TRAFFIC_NAME = 'Skip Tanaka, Traffic';

/** General traffic color. Needs {street} and/or {district}. */
export const TRAFFIC_ANY: readonly string[] = [
  'Traffic on {street} is moving like a sleeping turtle that has seen things. Expect delays, and a lot of honking in a minor key.',
  'Over {district} the picture is clear: a lot of cars, a lot of opinions, and one man in a van yelling about the mayor.',
  'It is {time} and {street} is wide open. If you want to go fast, now is the time. If you want to live, also now is the time.',
  'Skip Tanaka in the chopper. {Street} is a parking lot with ambition. Take the harbor road and bring a snack.',
  'Looking down at {district}, I see tiny cars, tiny people, and one tiny seagull staring at me like I owe it money.',
  'Light traffic in {district}, heavy traffic in my head. Chopper update: I am out of snacks.',
  'Delays on {street} due to an unscheduled "mystery slowdown". The mystery is a man walking a goat. Back to you.',
  'Bridges are clear. Tunnels are clear. {Street} has a cat on the median who is pointing a very specific finger at the city.',
  'The commute on {street} is brought to you by regret and a long, slow, sad accordion.',
  'Skip Tanaka, STATIC FM. Delays near {district} for "road art". The art is a pothole. The pothole is named Gerald.',
];

/** A specific hazard, from the latest beat. */
export const TRAFFIC_HAZARD: Partial<Record<BeatKind, readonly string[]>> = {
  props: [
    'Debris alert on {street}: scattered {things}. Please do not drive through the {thing}, it is mostly in the air now.',
    'Skip Tanaka here. {Nthings} on {street} are no longer where they were. Expect a very creative detour.',
  ],
  crash_cop: [
    'Skip Tanaka, Traffic. A cruiser has an unplanned dent on {street}. Lanes are partly blocked by a very serious man with a notepad.',
  ],
  crash_car: [
    'Fender bender on {street}. Two cars, one conversation, zero eye contact. Expect delays.',
  ],
  crash_building: [
    'A car met a building on {street}. The building is winning. Delays in both directions, mostly the one going into the building.',
  ],
  crash_wall: [
    'Slowdown on {street} where a car and a wall are "talking it out". Bring patience, avoid the wall.',
  ],
  busted: [
    'Lanes on {street} are closed for a "law enforcement meet and greet". Take the long way, it has better views.',
  ],
  escaped: [
    'A high speed pursuit just wrapped up near {street}. Sirens fading, adrenaline climbing, traffic returning to normal. Mostly.',
  ],
  speeding: [
    'Radar is lighting up near {street} for {kmh} km/h. That is not a speed, that is a rumor.',
  ],
  big_air: [
    'Note to pilots: a car was briefly airborne over {street}. Please check your altitude and your sense of humor.',
  ],
  near_miss: [
    'Close calls reported on {street}. Drivers are advised to flinch early and often.',
  ],
};
