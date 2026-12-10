/** Single place that changes the player's money, so every change emits a cash_changed event. */
import type { SimContext } from './context';

export function addCash(ctx: Pick<SimContext, 'state' | 'events'>, delta: number, reason: string): void {
  if (delta === 0) return;
  const player = ctx.state.player;
  player.cash = Math.max(0, player.cash + delta);
  ctx.events.emit({ type: 'cash_changed', t: ctx.state.time, cash: player.cash, delta, reason });
}
