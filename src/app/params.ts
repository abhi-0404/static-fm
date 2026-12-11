import { parseNightSeconds } from '../game/night';
import type { QualityLevel } from '../render/quality';

/** Options read from the page URL. */
export interface Params {
  seed: number;
  /** ?test=1: deterministic hooks on window.__game, no title screen, no audio, sim only advances via step(). */
  test: boolean;
  /** ?fake=1: dev mode with a fake city and fake services (no sim or AI). */
  fake: boolean;
  /** ?render=0: skip drawing (faster headless runs). */
  render: boolean;
  /** ?ai=URL: remote AI endpoint override. */
  aiUrl: string | null;
  /** ?quality=low|medium|high override. */
  quality: QualityLevel | null;
  /** ?clock=0..1 starts the day-night clock at that point (0 golden hour, 0.4 night, 0.88 day). */
  clock: number | null;
  /** ?night=seconds: length of one night in sim seconds (default 720, 12 minutes). Short values are handy for tests. */
  night: number;
}

/** Parse the current location. Test mode defaults the seed to 42. */
export function parseParams(search: string = window.location.search): Params {
  const q = new URLSearchParams(search);
  const test = q.get('test') === '1';
  const raw = q.get('seed');
  const parsed = raw !== null && raw !== '' ? Number(raw) : NaN;
  const seed = Number.isFinite(parsed) ? Math.trunc(parsed) : test ? 42 : Math.floor(Math.random() * 1_000_000);
  const quality = q.get('quality');
  return {
    seed,
    test,
    fake: q.get('fake') === '1',
    render: q.get('render') !== '0',
    aiUrl: q.get('ai'),
    quality: quality === 'low' || quality === 'medium' || quality === 'high' ? quality : null,
    clock: q.get('clock') !== null && Number.isFinite(Number(q.get('clock'))) ? Number(q.get('clock')) : null,
    night: parseNightSeconds(q.get('night')),
  };
}
