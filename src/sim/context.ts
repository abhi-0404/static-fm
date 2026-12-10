/** Shared services the simulation subsystems use. Built once by createSim and handed to each system. */
import type { Rng } from '../core/rng';
import type { CrashTarget, EventBus } from '../core/events';
import type { CollisionContext } from './collision';
import type { PropField } from './props';
import type { SimState, Vec2, Vehicle, VehicleModel, VehicleRole } from './types';

/** A collision involving a vehicle, queued during movement and turned into events and heat afterwards. */
export interface Impact {
  vehicle: Vehicle;
  /** The other vehicle for car-vs-car impacts. */
  other: Vehicle | null;
  kind: CrashTarget;
  /** Closing speed in m/s. */
  speed: number;
}

export interface SimContext {
  readonly state: SimState;
  readonly events: EventBus;
  readonly rng: Rng;
  readonly collision: CollisionContext;
  readonly props: PropField;
  /** Impacts recorded this step. Cleared at the start of every step. */
  readonly impacts: Impact[];
  nextId(): number;
  addVehicle(model: VehicleModel, color: string, role: VehicleRole, pos: Vec2, heading: number): Vehicle;
  removeVehicle(id: number): void;
  playerVehicle(): Vehicle | null;
  /** Rebuild the vehicle grid from current positions (call after spawning or teleporting vehicles). */
  reindex(): void;
  /** Vehicles within `r` of a point, from the grid of the last reindex. The returned array is reused: copy it to keep it past the next call. */
  vehiclesNear(x: number, z: number, r: number): Vehicle[];
  streetAt(p: Vec2): string;
}
