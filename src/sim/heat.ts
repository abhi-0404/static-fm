/** Heat (wanted level) bookkeeping: rises, decays, and the chase_started / chase_ended / heat_changed events. */
import type { SimContext } from './context';

export const MAX_HEAT = 5;

export class HeatTracker {
  private chaseStart = 0;

  constructor(private readonly ctx: Pick<SimContext, 'state' | 'events' | 'streetAt'>) {}

  /** Stars shown on the HUD (0-5). */
  get stars(): number {
    return Math.max(0, Math.ceil(this.ctx.state.player.heat - 1e-9));
  }

  /** Raise heat by `amount` (negative amounts cool it). */
  add(amount: number, reason: string): void {
    this.set(this.ctx.state.player.heat + amount, reason);
  }

  /** Set heat directly, emitting heat_changed when the star count moves and chase events at 0 boundaries. */
  set(heat: number, reason: string, outcome: 'escaped' | 'busted' = 'escaped'): void {
    const { state, events } = this.ctx;
    const player = state.player;
    const fromStars = this.stars;
    const next = Math.min(MAX_HEAT, Math.max(0, heat));
    if (next > player.heat) player.unseenFor = 0;
    player.heat = next;
    const toStars = this.stars;
    if (toStars === fromStars) return;
    events.emit({ type: 'heat_changed', t: state.time, from: fromStars, to: toStars, reason });
    if (fromStars === 0) {
      this.chaseStart = state.time;
      events.emit({ type: 'chase_started', t: state.time, heat: toStars, street: state.street });
    } else if (toStars === 0) {
      this.finishChase(outcome);
    }
  }

  /** Cool heat by `amount`. Returns true when it just reached zero. */
  cool(amount: number): boolean {
    const had = this.ctx.state.player.heat > 0;
    if (!had) return false;
    this.set(this.ctx.state.player.heat - amount, 'lost the cops');
    return this.ctx.state.player.heat === 0;
  }

  private finishChase(outcome: 'escaped' | 'busted'): void {
    const { state, events } = this.ctx;
    if (outcome === 'escaped') state.stats.chasesEscaped++;
    else state.stats.busts++;
    events.emit({ type: 'chase_ended', t: state.time, outcome, duration: state.time - this.chaseStart, street: state.street });
  }
}
