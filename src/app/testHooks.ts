import type { AIStats } from '../ai/types';
import type { GameEvent } from '../core/events';
import { NO_INPUT, type InputState, type SimApi, type SimState } from '../sim/types';
import type { FameSnapshot } from '../game/fame';
import type { RecapData } from '../game/recap';
import type { AiredLineView } from '../ui/contracts';

/** The object exposed as `window.__game` when the URL has ?test=1. */
export interface TestHooks {
  sim: SimApi;
  /** Advance the sim `n` fixed steps with a constant input (interact applies to the first step only). */
  step(n: number, input?: Partial<InputState>): void;
  state(): SimState;
  events(): GameEvent[];
  radioLines(): AiredLineView[];
  readonly ai: AIStats | null;
  /** Current chase-camera position (for camera occlusion checks). */
  camera(): { x: number; y: number; z: number };
  /** The player's fame on STATIC FM (points, tier, tier name, progress). */
  fame(): FameSnapshot;
  /**
   * End the night now (what "Sign off for the night" does): the sim stops, the host signs off, and the recap card shows.
   * Resolves with the recap data once the card is up.
   */
  endNight(): Promise<RecapData | null>;
  /** Night state: 'running' | 'ending' | 'over', progress 0..1 and its length in sim seconds. */
  night(): { phase: 'running' | 'ending' | 'over'; progress: number; lengthS: number };
  /** The recap shown on the card, or null before the night ends. */
  recap(): RecapData | null;
  ready: boolean;
}

declare global {
  interface Window {
    __game?: TestHooks;
  }
}

/** What the hooks need from the running game. */
export interface TestHookSource {
  sim: SimApi;
  /** Run one step including renderer capture and per-step services (radio, gig director). */
  stepOnce(input: InputState): void;
  radioLines(): AiredLineView[];
  aiStats(): AIStats | null;
  cameraPosition(): { x: number; y: number; z: number };
  fame(): FameSnapshot;
  endNight(): Promise<RecapData | null>;
  night(): { phase: 'running' | 'ending' | 'over'; progress: number; lengthS: number };
  recap(): RecapData | null;
}

/** Install window.__game for Playwright and bots. */
export function installTestHooks(src: TestHookSource): TestHooks {
  const hooks: TestHooks = {
    sim: src.sim,
    step(n, input = {}) {
      for (let i = 0; i < n; i++) src.stepOnce({ ...NO_INPUT, ...input, interact: i === 0 && input.interact === true });
    },
    state: () => src.sim.state,
    events: () => src.sim.events.history,
    radioLines: () => src.radioLines(),
    get ai() {
      return src.aiStats();
    },
    camera: () => src.cameraPosition(),
    fame: () => src.fame(),
    endNight: () => src.endNight(),
    night: () => src.night(),
    recap: () => src.recap(),
    ready: true,
  };
  window.__game = hooks;
  return hooks;
}

