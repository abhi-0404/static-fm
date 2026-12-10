import { SIM_DT } from '../sim/types';

const MAX_STEPS_PER_FRAME = 5;
const MAX_FRAME_S = 0.1;

/** What the loop calls. */
export interface LoopHooks {
  /** Run exactly one fixed sim step (including input sampling). */
  step(): void;
  /** Draw a frame. `alpha` (0..1) is how far we are into the next sim step; `dt` is real seconds since the last frame. */
  frame(alpha: number, dt: number): void;
  /** When true the sim does not advance (menus, title) but frames are still drawn. */
  simPaused(): boolean;
}

/**
 * Fixed-timestep loop: the sim advances in SIM_DT steps from an accumulator (at most 5 per frame, so a slow
 * frame cannot cause a spiral of death) and rendering interpolates with `alpha`.
 */
export class GameLoop {
  private raf = 0;
  private last = 0;
  private acc = 0;
  private running = false;

  constructor(private readonly hooks: LoopHooks) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(MAX_FRAME_S, Math.max(0, (now - this.last) / 1000));
    this.last = now;

    if (this.hooks.simPaused()) {
      this.acc = 0;
      this.hooks.frame(1, dt);
      return;
    }
    this.acc += dt;
    let steps = 0;
    while (this.acc >= SIM_DT && steps < MAX_STEPS_PER_FRAME) {
      this.hooks.step();
      this.acc -= SIM_DT;
      steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME) this.acc = 0;
    this.hooks.frame(this.acc / SIM_DT, dt);
  };
}
