import type { AIStats } from '../ai/types';
import type { GameEvent } from '../core/events';
import { NO_INPUT, type InputState, type SimApi, type SimState } from '../sim/types';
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
    ready: true,
  };
  window.__game = hooks;
  return hooks;
}

