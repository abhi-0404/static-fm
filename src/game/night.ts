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

export class NightClock {
  constructor(readonly lengthSeconds: number = DEFAULT_NIGHT_SECONDS) {}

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
