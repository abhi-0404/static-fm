import { Autopilot } from '../sim/autopilot';
import { dist } from '../sim/math';
import { NO_INPUT, type SimApi, type SimState, type Vec2 } from '../sim/types';

/** Restart the demo drive after this many simulated seconds (keeps heat, wrecks and props from piling up). */
const MAX_RUN_S = 240;
/** Restart when the car has not made progress for this long. */
const STUCK_S = 20;
/** Goals are landmarks between these distances from the car, so every leg is a visible drive. */
const MIN_LEG_M = 110;
const MAX_LEG_M = 380;

/**
 * Title-screen attract mode: a second, real simulation of the same city driven by the autopilot from landmark to
 * landmark. The chase camera follows its car behind the title card (and in demo videos). It never touches the real
 * game sim, so pressing start always begins a fresh game. It is cheap: one extra sim stepped at 60 Hz (0.1 to 0.7 ms).
 */
export class AttractMode {
  private sim!: SimApi;
  private pilot!: Autopilot;
  private runs = 0;
  private legs = 0;
  private anchor: Vec2 = { x: 0, z: 0 };
  private anchorTime = 0;

  constructor(private readonly makeSim: () => SimApi) {
    this.restart();
  }

  /** The attract simulation's state (render this while the title is showing). */
  get state(): SimState {
    return this.sim.state;
  }

  /** Advance the demo by one fixed sim step. */
  step(): void {
    const s = this.sim.state;
    if (this.pilot.arrived || !this.pilot.hasGoal) this.nextGoal();
    this.sim.step(s.player.busted ? NO_INPUT : this.pilot.next());
    if (s.player.busted || s.time > MAX_RUN_S) {
      this.restart();
      return;
    }
    if (s.player.mode === 'vehicle' && dist(s.player.pos, this.anchor) < 3) {
      if (s.time - this.anchorTime > STUCK_S) this.restart();
    } else {
      this.anchor = { x: s.player.pos.x, z: s.player.pos.z };
      this.anchorTime = s.time;
    }
  }

  private restart(): void {
    this.sim = this.makeSim();
    this.pilot = new Autopilot(this.sim, { cruise: 20, arriveRadius: 18 });
    this.runs++;
    this.legs = this.runs * 2;
    this.anchor = { ...this.sim.state.player.pos };
    this.anchorTime = 0;
    this.nextGoal();
  }

  private nextGoal(): void {
    const { world, player } = this.sim.state;
    const ls = world.landmarks;
    if (ls.length === 0) return;
    let pick: Vec2 | null = null;
    for (let i = 0; i < ls.length; i++) {
      const l = ls[(this.legs + i) % ls.length]!;
      const d = dist(player.pos, l.pos);
      if (d >= MIN_LEG_M && d <= MAX_LEG_M) {
        this.legs += i + 1;
        pick = l.pos;
        break;
      }
    }
    if (!pick) pick = ls[this.legs++ % ls.length]!.pos;
    this.pilot.setGoal(pick);
  }
}
