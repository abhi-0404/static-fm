/**
 * The simulation: wires the world, vehicles, pedestrians, police, gigs and player together behind SimApi.
 * Pure and deterministic: the same seed and input sequence always produce the same run.
 */
import { EventBus, type PropKind } from '../core/events';
import { Rng, hashString } from '../core/rng';
import { createCollisionContext } from './collision';
import type { SimContext, Impact } from './context';
import { GigSystem, resolveGigTarget } from './gigs';
import { HeatTracker } from './heat';
import { MovementSystem } from './movement';
import { sidewalkNear, snapToRoad, streetNameAt } from './nav';
import { EventObserver } from './observer';
import { PedestrianSystem } from './pedestrians';
import { PlayerController } from './player';
import { PoliceSystem } from './police';
import { PropField, generateProps } from './props';
import { ResprayGarage } from './respray';
import { PointGrid } from './spatial';
import { TrafficSystem } from './traffic';
import {
  type GigSpec,
  type InputState,
  NO_INPUT,
  SIM_DT,
  type SimApi,
  type SimState,
  type Vec2,
  type Vehicle,
  type VehicleModel,
  type VehicleRole,
} from './types';
import { createVehicle } from './vehicle';
import { getModel } from './vehicleModels';
import { generateWorld } from './world';

const TRAFFIC_COUNT = 32;
const PARKED_COUNT = 40;
const PED_COUNT = 60;
const GRID_CELL = 16;

/** Build a fresh simulation for a seed. */
export function createSim(seed: number): SimApi {
  return new Simulation(seed);
}

class Simulation implements SimApi {
  readonly state: SimState;
  readonly events = new EventBus();

  private readonly ctx: SimContext;
  private readonly grid: PointGrid;
  private readonly heat: HeatTracker;
  private readonly traffic: TrafficSystem;
  private readonly peds: PedestrianSystem;
  private readonly police: PoliceSystem;
  private readonly gigs: GigSystem;
  private readonly respray: ResprayGarage;
  private readonly player: PlayerController;
  private readonly movement: MovementSystem;
  private readonly observer: EventObserver;
  private idCounter = 1;

  constructor(seed: number) {
    const world = generateWorld(seed);
    const props = generateProps(world);
    const start = this.startPlace(world);
    this.state = {
      time: 0,
      tick: 0,
      world,
      player: { mode: 'foot', pos: start.walker, heading: start.heading, vehicleId: null, cash: 500, heat: 0, busted: false, unseenFor: 0 },
      vehicles: [],
      peds: [],
      props,
      gig: null,
      offers: [],
      stats: { crashes: 0, nearMisses: 0, propsSmashed: 0, carsTaken: 0, chasesEscaped: 0, busts: 0, gigsDone: 0, topSpeed: 0, distance: 0, airTime: 0 },
      street: '',
      district: '',
    };
    this.grid = new PointGrid(world.bounds, GRID_CELL);
    this.ctx = this.createContext(seed, new PropField(props));
    this.heat = new HeatTracker(this.ctx);
    this.traffic = new TrafficSystem(this.ctx);
    this.peds = new PedestrianSystem(this.ctx);
    this.police = new PoliceSystem(this.ctx, this.heat, this.traffic);
    this.gigs = new GigSystem(this.ctx, this.heat);
    this.respray = new ResprayGarage(this.ctx, this.heat);
    this.player = new PlayerController(this.ctx, this.police);
    this.movement = new MovementSystem(this.ctx, (prop, by) => this.onPropSmashed(prop, by));
    this.observer = new EventObserver(this.ctx);
    this.populate(start);
  }

  step(input: InputState): void {
    const s = this.state;
    s.tick++;
    s.time = s.tick * SIM_DT;
    this.player.update(s.player.busted ? NO_INPUT : input, SIM_DT);
    this.traffic.update(SIM_DT);
    this.peds.update(SIM_DT);
    this.movement.step(SIM_DT);
    this.player.syncToVehicle();
    this.observer.update();
    this.police.update(SIM_DT);
    this.respray.update();
    this.gigs.update(SIM_DT);
  }

  addOffer(spec: GigSpec): void {
    this.gigs.addOffer(spec);
  }

  startGig(id: string): boolean {
    return this.gigs.start(id);
  }

  abandonGig(): void {
    this.gigs.abandon();
  }

  resolveTarget(at: string): Vec2 | null {
    return resolveGigTarget(this.state.world, at);
  }

  teleport(pos: Vec2): void {
    const b = this.state.world.bounds;
    this.player.teleport({ x: Math.min(Math.max(pos.x, b.minX + 2), b.maxX - 2), z: Math.min(Math.max(pos.z, b.minZ + 2), b.maxZ - 2) });
  }

  setHeat(h: number): void {
    this.heat.set(h, 'debug');
  }

  /** A prop was knocked over: report it if the player did it, and let nearby police react. */
  private onPropSmashed(prop: { kind: PropKind; pos: Vec2 }, by: Vehicle): void {
    if (by.role !== 'player') return;
    const { state, events } = this.ctx;
    state.stats.propsSmashed++;
    events.emit({ type: 'prop_smashed', t: state.time, prop: prop.kind, street: state.street });
    this.police.reportVandalism(prop.pos);
  }

  private createContext(seed: number, props: PropField): SimContext {
    const state = this.state;
    const impacts: Impact[] = [];
    const scratch: number[] = [];
    const near: Vehicle[] = [];
    let playerCar: Vehicle | null = null;
    const reindex = (): void => {
      this.grid.clear();
      state.vehicles.forEach((v, i) => this.grid.insert(i, v.pos.x, v.pos.z));
    };
    return {
      state,
      events: this.events,
      rng: new Rng(hashString(`sim:${seed}`)),
      collision: createCollisionContext(state.world),
      props,
      impacts,
      nextId: () => this.idCounter++,
      addVehicle: (model: VehicleModel, color: string, role: VehicleRole, pos: Vec2, heading: number) => {
        const v = createVehicle(this.idCounter++, model, color, role, pos, heading);
        state.vehicles.push(v);
        return v;
      },
      removeVehicle: (id: number) => {
        const i = state.vehicles.findIndex((v) => v.id === id);
        if (i >= 0) state.vehicles.splice(i, 1);
        reindex();
      },
      playerVehicle: () => {
        const id = state.player.vehicleId;
        if (id === null) return null;
        if (playerCar?.id !== id) playerCar = state.vehicles.find((v) => v.id === id) ?? null;
        return playerCar;
      },
      reindex,
      vehiclesNear: (x: number, z: number, r: number) => {
        near.length = 0;
        for (const i of this.grid.query(x, z, r, scratch)) {
          const v = state.vehicles[i];
          if (v && Math.hypot(v.pos.x - x, v.pos.z - z) <= r) near.push(v);
        }
        return near;
      },
      streetAt: (p: Vec2) => streetNameAt(state.world, p),
    };
  }

  /** Where the player starts: on the pavement beside the STATIC FM tower, with a car parked at the kerb. */
  private startPlace(world: SimState['world']): { walker: Vec2; heading: number; car: Vec2; carHeading: number } {
    const tower = world.landmarks.find((l) => l.id === 'radio_tower')!;
    const hit = snapToRoad(world, tower.pos);
    const kerb = hit.road.width / 2 - 1.3;
    const car = { x: hit.point.x + kerb, z: hit.point.z + 10 };
    return { walker: sidewalkNear(world, car), heading: Math.PI, car, carHeading: -Math.PI / 2 };
  }

  private populate(start: { car: Vec2; carHeading: number }): void {
    this.ctx.addVehicle(getModel('vesta_comet'), '#e63946', 'abandoned', start.car, start.carHeading);
    this.ctx.reindex();
    this.traffic.populate(TRAFFIC_COUNT, PARKED_COUNT);
    this.peds.populate(PED_COUNT);
    this.police.spawnPatrols();
    this.ctx.reindex();
  }
}
