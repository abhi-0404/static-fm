/**
 * Spritz & Shine Respray: the cash sink that beats the cops. Drive into the garage slowly while wanted, pay
 * 150 per star, and the car comes out repainted and repaired with the heat gone. It does not work if a cop is
 * close enough to see you go in.
 *
 * Event order on success: cash_changed, respray, then heat_changed and (when a chase was active) chase_ended
 * 'escaped', which counts as a normal escape in the stats.
 */
import type { SimContext } from './context';
import type { HeatTracker } from './heat';
import { dist } from './math';
import { speedOf } from './vehicle';
import type { SimState, Vec2 } from './types';
import { VEHICLE_COLORS } from './vehicleModels';
import { addCash } from './cash';

/** Landmark id of the garage in the world layout. */
export const RESPRAY_ID = 'respray';
/** Dollars per star of heat. */
export const RESPRAY_COST_PER_STAR = 150;
/** The car must be slower than this (m/s) when it rolls in. */
export const RESPRAY_MAX_SPEED = 5;
/** How close to the garage door (metres) counts as driving in. */
export const RESPRAY_RADIUS = 10;
/** A police car this close (metres) to the player "saw you go in". */
export const RESPRAY_COP_RADIUS = 25;

/** Why a respray is (not) available right now. 'ready' means driving in at this speed would work. */
export type ResprayStatus = 'ready' | 'away' | 'on_foot' | 'no_heat' | 'too_fast' | 'no_cash' | 'cop_near';

/** Cost in dollars for a given heat (stars shown on the HUD). */
export function resprayCost(heat: number): number {
  return RESPRAY_COST_PER_STAR * Math.max(0, Math.ceil(heat - 1e-9));
}

/** The garage position in this world, or null (fake worlds have none). */
export function garagePos(state: Pick<SimState, 'world'>): Vec2 | null {
  return state.world.landmarks.find((l) => l.id === RESPRAY_ID)?.pos ?? null;
}

/**
 * Pure rule check from the state alone, used by the sim and by the HUD hint. Order matters: the cheap
 * "are you even there" checks come first so this is safe to call every frame.
 */
export function resprayStatus(state: SimState): ResprayStatus {
  const garage = garagePos(state);
  const p = state.player;
  if (!garage || dist(garage, p.pos) > RESPRAY_RADIUS) return 'away';
  const car = p.vehicleId === null ? undefined : state.vehicles.find((v) => v.id === p.vehicleId);
  if (!car || p.busted) return 'on_foot';
  if (p.heat <= 0) return 'no_heat';
  if (speedOf(car) >= RESPRAY_MAX_SPEED) return 'too_fast';
  if (p.cash < resprayCost(p.heat)) return 'no_cash';
  const seen = state.vehicles.some((v) => v.role === 'police' && dist(v.pos, p.pos) <= RESPRAY_COP_RADIUS);
  return seen ? 'cop_near' : 'ready';
}

export class ResprayGarage {
  constructor(
    private readonly ctx: SimContext,
    private readonly heat: HeatTracker,
  ) {}

  /** Run once per step after the cops have moved. */
  update(): void {
    const { state, events } = this.ctx;
    if (resprayStatus(state) !== 'ready') return;
    const car = this.ctx.playerVehicle();
    if (!car) return;
    const cost = resprayCost(state.player.heat);
    addCash(this.ctx, -cost, 'Spritz & Shine respray');
    const options = VEHICLE_COLORS.filter((c) => c !== car.color);
    car.color = this.ctx.rng.pick(options);
    car.damage = 0;
    events.emit({ type: 'respray', t: state.time, cost, color: car.color, street: state.street });
    this.heat.set(0, 'respray');
  }
}
