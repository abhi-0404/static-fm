/** Shared helpers for the simulation tests. */
import { vi } from 'vitest';
import type { GameEvent, GameEventType, EventOf } from '../../src/core/events';
import { NO_INPUT, type InputState, type SimApi, type Vec2, type Vehicle, type VehicleRole } from '../../src/sim/types';
import { createVehicle } from '../../src/sim/vehicle';
import { getModel } from '../../src/sim/vehicleModels';

/** Simulation scenarios are CPU heavy and the machine is shared, so allow generous time. */
vi.setConfig({ testTimeout: 60_000 });

export function runTicks(sim: SimApi, ticks: number, input: Partial<InputState> = {}): void {
  const full = { ...NO_INPUT, ...input };
  for (let i = 0; i < ticks; i++) sim.step(full);
}

export function eventsOf<K extends GameEventType>(sim: SimApi, type: K): EventOf<K>[] {
  return sim.events.history.filter((e): e is EventOf<K> => e.type === type);
}

export function lastEvent(sim: SimApi): GameEvent | undefined {
  return sim.events.history[sim.events.history.length - 1];
}

/** Add a vehicle straight into the state (tests only). It joins the spatial index on the next step. */
export function addVehicle(sim: SimApi, modelId: string, pos: Vec2, heading: number, role: VehicleRole): Vehicle {
  const id = Math.max(0, ...sim.state.vehicles.map((v) => v.id)) + 1000;
  const v = createVehicle(id, getModel(modelId), '#e63946', role, pos, heading);
  sim.state.vehicles.push(v);
  return v;
}

/** Remove every vehicle except the listed ones, for scenarios that need a quiet street. */
export function clearVehicles(sim: SimApi, keep: Vehicle[] = []): void {
  sim.state.vehicles.splice(0, sim.state.vehicles.length, ...keep);
}

/** Press interact next to the starter car and return the car the player now drives. */
export function enterStarterCar(sim: SimApi): Vehicle {
  runTicks(sim, 2);
  runTicks(sim, 1, { interact: true });
  const id = sim.state.player.vehicleId;
  const car = sim.state.vehicles.find((v) => v.id === id);
  if (!car) throw new Error('player did not enter the starter car');
  return car;
}

/** Start of Noodle Street (east-west, z = -135), a long straight road for driving tests. */
export const STRAIGHT_START: Vec2 = { x: -300, z: -135 };
