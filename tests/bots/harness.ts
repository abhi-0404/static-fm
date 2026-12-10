/** Shared plumbing for the headless bots: sanity checks, event counting, flee targets and a summary line. */
import { dist } from '../../src/sim/math';
import type { SimApi, Vec2 } from '../../src/sim/types';

export const SIM_HZ = 60;

export interface BotRun {
  name: string;
  ticks: number;
  elapsedMs: number;
  counts: Record<string, number>;
}

/** Count every event the sim emits (the bus history is capped, so count live). */
export function countEvents(sim: SimApi): Record<string, number> {
  const counts: Record<string, number> = {};
  sim.events.onAny((e) => {
    counts[e.type] = (counts[e.type] ?? 0) + 1;
  });
  return counts;
}

function check(ok: boolean, message: string): void {
  if (!ok) throw new Error(message);
}

/**
 * Throw if the world is in a broken state: NaN anywhere, the player out of bounds, runaway entity counts.
 * Plain checks rather than expect(): this runs thousands of times per bot.
 */
export function assertSane(sim: SimApi, label: string): void {
  const s = sim.state;
  const b = s.world.bounds;
  const p = s.player.pos;
  check(Number.isFinite(p.x) && Number.isFinite(p.z), `${label}: player position is not finite`);
  check(p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ, `${label}: player out of bounds (${p.x}, ${p.z})`);
  check(Number.isFinite(s.player.heat) && s.player.heat >= 0 && s.player.heat <= 5, `${label}: heat out of range`);
  check(Number.isFinite(s.player.cash) && s.player.cash >= 0, `${label}: cash not sane`);
  for (const v of s.vehicles) {
    const finite = [v.pos.x, v.pos.z, v.vel.x, v.vel.z, v.heading, v.angVel, v.damage, v.airY].every(Number.isFinite);
    check(finite, `${label}: vehicle ${v.id} (${v.role}) has a non-finite value`);
    check(v.pos.x >= b.minX - 1 && v.pos.x <= b.maxX + 1 && v.pos.z >= b.minZ - 1 && v.pos.z <= b.maxZ + 1, `${label}: vehicle ${v.id} out of bounds`);
    check(v.damage >= 0 && v.damage <= 1, `${label}: vehicle damage out of range`);
  }
  for (const ped of s.peds) check(Number.isFinite(ped.pos.x) && Number.isFinite(ped.pos.z), `${label}: ped position not finite`);
  check(s.vehicles.length <= 130, `${label}: vehicle count ${s.vehicles.length} unbounded`);
  check(s.peds.length === 60, `${label}: ped count changed`);
  check(s.props.length >= 280, `${label}: props vanished`);
  check(s.offers.length <= 4, `${label}: too many offers`);
  check(sim.events.history.length <= 500, `${label}: event history unbounded`);
}

/** A good place to run to: far from the police, but not so far that the route is long. */
export function pickFleeGoal(sim: SimApi): Vec2 {
  const { player, vehicles, world } = sim.state;
  const cops = vehicles.filter((v) => v.role === 'police');
  let best = world.intersections[0]!;
  let bestScore = -Infinity;
  for (const ix of world.intersections) {
    const d = dist(player.pos, ix);
    if (d < 60 || d > 320) continue;
    const nearestCop = cops.reduce((m, c) => Math.min(m, dist(c.pos, ix)), 1000);
    const score = nearestCop - 0.4 * d;
    if (score > bestScore) {
      bestScore = score;
      best = ix;
    }
  }
  return best;
}

export function summarize(run: BotRun): string {
  const tps = Math.round(run.ticks / (run.elapsedMs / 1000));
  const top = Object.entries(run.counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([k, n]) => `${k}=${n}`)
    .join(' ');
  return `[bot:${run.name}] ${run.ticks} ticks in ${(run.elapsedMs / 1000).toFixed(1)}s (${tps} ticks/s, ${(run.elapsedMs / run.ticks).toFixed(3)} ms/tick) events: ${top}`;
}

/** Print a summary line straight to stdout (vitest hides console output of passing tests in some reporters). */
export function report(...parts: string[]): void {
  process.stdout.write(`${parts.join(' ')}\n`);
}
