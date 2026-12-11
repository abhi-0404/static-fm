/**
 * The night: a session is one in-game night. Pure helpers, no DOM.
 * The clock runs on SIM time, so pausing (menus, modals) never burns the night. The renderer's sky follows
 * the same progress, from golden hour (0) to sunrise (0.8 of its loop), so the sign-off lands at dawn.
 */

/** Default length of a night in sim seconds (12 minutes). */
export const DEFAULT_NIGHT_SECONDS = 720;
export const MIN_NIGHT_SECONDS = 5;
export const MAX_NIGHT_SECONDS = 7200;
/** How much of the sky's 0..1 day loop one night covers: golden hour (0) to sunrise (0.8). */
export const NIGHT_SKY_SPAN = 0.8;

/** Parse the `?night=seconds` URL parameter. Anything missing or silly falls back to the default. */
export function parseNightSeconds(raw: string | null): number {
  if (raw === null || raw === '') return DEFAULT_NIGHT_SECONDS;
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_NIGHT_SECONDS;
  return Math.min(MAX_NIGHT_SECONDS, Math.max(MIN_NIGHT_SECONDS, n));
}

/** In-world minutes after midnight that the sky shows at its day clock 0 (golden hour): 7:30 PM. */
export const SKY_START_MINUTES = 19 * 60 + 30;
/** In-world minutes (counted from the same midnight, so 30 * 60 is 6:00 AM next day) at sunrise, day clock 0.8. */
export const SKY_SUNRISE_MINUTES = 30 * 60;
const SKY_MINUTES_PER_CLOCK = (SKY_SUNRISE_MINUTES - SKY_START_MINUTES) / NIGHT_SKY_SPAN;

/**
 * The radio's wall-clock string for a sky day-clock value (0..1, see src/render/sky.ts): "7:30 PM" at golden hour,
 * about 9:05 PM at sunset, 12:45 AM at full night and "6:00 AM" at sunrise. Pure.
 */
export function skyClockString(skyClock: number): string {
  const c = Number.isFinite(skyClock) ? ((skyClock % 1) + 1) % 1 : 0;
  const total = Math.round(SKY_START_MINUTES + c * SKY_MINUTES_PER_CLOCK) % (24 * 60);
  const h24 = Math.floor(total / 60);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(total % 60).padStart(2, '0')} ${h24 < 12 ? 'AM' : 'PM'}`;
}

export class NightClock {
  constructor(readonly lengthSeconds: number = DEFAULT_NIGHT_SECONDS) {}

  /** The in-world time the radio announces at this sim time: the same moment of the night the sky is showing. */
  timeString(simTime: number, startClock = 0): string {
    return skyClockString(this.skyClock(simTime, startClock));
  }

  /** 0 at the start of the night, 1 at sign-off time. */
  progress(simTime: number): number {
    return Math.min(1, Math.max(0, simTime / this.lengthSeconds));
  }

  remaining(simTime: number): number {
    return Math.max(0, this.lengthSeconds - simTime);
  }

  isOver(simTime: number): boolean {
    return simTime >= this.lengthSeconds;
  }

  /** The renderer's day-clock value (0..1, wrapping) for this moment of the night, given where the sky started. */
  skyClock(simTime: number, startClock = 0): number {
    return (((startClock + this.progress(simTime) * NIGHT_SKY_SPAN) % 1) + 1) % 1;
  }
}
