/**
 * Police: patrol cars at rest, a growing pursuit when heat rises, line-of-sight tracking (escape), and busting.
 * Heat itself lives in HeatTracker; this module decides when it goes up and when the chase is over.
 */
import { addCash } from './cash';
import { distToVehicle, lineOfSight } from './collision';
import type { SimContext } from './context';
import { driveToward } from './drive';
import type { HeatTracker } from './heat';
import { clamp, dist } from './math';
import { findRoute, sidewalkNear } from './nav';
import type { TrafficSystem } from './traffic';
import type { Vec2, Vehicle } from './types';
import { type DriveInput, speedOf, stepVehicleDynamics } from './vehicle';
import { POLICE_MODEL } from './vehicleModels';

interface CopBrain {
  route: Vec2[];
  routeIdx: number;
  replanIn: number;
  stuck: number;
  reverseFor: number;
  /** Formation slot 0-3: intercept, flank right, flank left, block ahead. */
  slot: number;
  /** Cached line of sight to the player, refreshed a few times a second. */
  los: boolean;
}

const PATROL_COUNT = 2;
const SPAWN_MIN_DIST = 110;
const VIEW_RANGE = 120;
const CLOSE_RANGE = 25;
const COOL_RATE = 0.35;
const BUST_TIME_VEHICLE = 3;
const BUST_TIME_FOOT = 1.5;
const BUSTED_SCREEN_TIME = 3;

export class PoliceSystem {
  private readonly brains = new Map<number, CopBrain>();
  private readonly input: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  private readonly aim: Vec2 = { x: 0, z: 0 };
  /** Whether any cop currently sees the player (refreshed 5 times a second). */
  private seen = false;
  private spawnTimer = 0;
  private bustTimer = 0;
  private bustedFor = 0;
  private rammedAt = -10;
  private reckless = -10;
  private speedingAt = -10;
  private smashAt = -10;

  constructor(
    private readonly ctx: SimContext,
    private readonly heat: HeatTracker,
    private readonly traffic: TrafficSystem,
  ) {}

  /** Patrol cars that exist from the start. */
  spawnPatrols(): void {
    for (let i = 0; i < PATROL_COUNT; i++) this.spawnCop(60);
  }

  /** Police cars within `r` metres of a point. */
  copsNear(p: Vec2, r: number): Vehicle[] {
    return this.ctx.vehiclesNear(p.x, p.z, r).filter((v) => v.role === 'police' && dist(v.pos, p) <= r);
  }

  /** Called when the player takes a car: police cars always count, other cars only if someone saw it. */
  reportCarTheft(car: Vehicle, wasPolice: boolean): void {
    if (wasPolice) {
      this.heat.add(2, 'stole a police car');
      return;
    }
    const p = car.pos;
    const witnessed = this.copsNear(p, 50).length > 0 || this.ctx.state.peds.some((ped) => dist(ped.pos, p) < 18);
    if (witnessed) this.heat.add(1, 'stole a car in front of witnesses');
  }

  /** Called when the player smashes a prop: cops nearby do not like vandalism. */
  reportVandalism(at: Vec2): void {
    const t = this.ctx.state.time;
    if (t - this.smashAt < 0.4 || this.copsNear(at, 35).length === 0) return;
    this.smashAt = t;
    this.heat.add(0.15, 'smashed things in front of police');
  }

  update(dt: number): void {
    const { state } = this.ctx;
    this.bustedFor = Math.max(0, this.bustedFor - dt);
    if (state.player.busted && this.bustedFor === 0) state.player.busted = false;

    const cops = state.vehicles.filter((v) => v.role === 'police');
    this.manageFleet(cops, dt);
    const pursuing = state.player.heat > 0 && !state.player.busted;
    for (const cop of cops) {
      if (pursuing) this.pursue(cop, dt);
      else this.patrol(cop, dt);
    }
    if (state.tick % 12 === 0) this.refreshVisibility(cops);
    this.processImpacts();
    if (pursuing) {
      this.trackEscape(dt);
      this.checkSpeedingPast(cops);
      this.checkBust(cops, dt);
    } else this.bustTimer = 0;
  }

  private manageFleet(cops: Vehicle[], dt: number): void {
    const { state } = this.ctx;
    const heat = state.player.heat;
    const desired = heat > 0 ? Math.ceil(heat) * 2 : PATROL_COUNT;
    this.spawnTimer -= dt;
    if (cops.length < desired && this.spawnTimer <= 0) {
      this.spawnTimer = heat > 0 ? 1.1 : 4;
      this.spawnCop(SPAWN_MIN_DIST);
    } else if (cops.length > desired) {
      const far = cops.find((c) => dist(c.pos, state.player.pos) > VIEW_RANGE + 20);
      if (far) {
        this.ctx.removeVehicle(far.id);
        this.brains.delete(far.id);
      }
    }
  }

  private spawnCop(minPlayerDist: number): void {
    const cop = this.traffic.spawn(POLICE_MODEL, 'police', minPlayerDist, 300) ?? this.traffic.spawn(POLICE_MODEL, 'police', minPlayerDist);
    if (cop) this.brains.set(cop.id, this.newBrain());
  }

  private newBrain(): CopBrain {
    return { route: [], routeIdx: 0, replanIn: 0, stuck: 0, reverseFor: 0, slot: this.ctx.rng.int(0, 3), los: false };
  }

  private brainOf(cop: Vehicle): CopBrain {
    let b = this.brains.get(cop.id);
    if (!b) this.brains.set(cop.id, (b = this.newBrain()));
    return b;
  }

  private patrol(cop: Vehicle, dt: number): void {
    cop.sirenOn = false;
    this.traffic.driveLane(cop, dt, 1.05);
  }

  private pursue(cop: Vehicle, dt: number): void {
    const { state } = this.ctx;
    const brain = this.brainOf(cop);
    const stars = Math.ceil(state.player.heat);
    const player = state.player.pos;
    const pv = this.playerVel();
    const playerSpeed = Math.hypot(pv.x, pv.z);
    const d = dist(cop.pos, player);
    const top = cop.model.maxSpeed * (0.78 + 0.03 * stars);
    cop.sirenOn = true;
    if (state.tick % 6 === cop.id % 6) brain.los = lineOfSight(this.ctx.collision, cop.pos.x, cop.pos.z, player.x, player.z);

    let desired: number;
    if (d < 45 && (d < 14 || brain.los)) {
      desired = this.interceptAim(brain, d, player, pv, playerSpeed, top);
    } else {
      desired = top;
      this.followRoute(cop, brain, player, dt);
    }

    driveToward(cop, this.aim, desired, this.input);
    if (brain.reverseFor > 0) {
      brain.reverseFor -= dt;
      this.input.throttle = 0;
      this.input.brake = 1;
      this.input.steer = -this.input.steer;
    } else {
      const speed = speedOf(cop);
      brain.stuck = speed < 1.5 && desired > 4 ? brain.stuck + dt : 0;
      if (brain.stuck > 1.5) {
        brain.stuck = 0;
        brain.reverseFor = 1.1;
      }
    }
    stepVehicleDynamics(cop, this.input, dt);
  }

  /** Aim point for close pursuit: intercept, flank or block ahead; surround the player once they have stopped. */
  private interceptAim(brain: CopBrain, d: number, player: Vec2, pv: Vec2, playerSpeed: number, top: number): number {
    const aim = this.aim;
    aim.x = player.x + pv.x * 0.7;
    aim.z = player.z + pv.z * 0.7;
    if (playerSpeed < 5 && d < 16) {
      const angle = (brain.slot * Math.PI) / 2 + Math.PI / 4;
      aim.x = player.x + Math.cos(angle) * 3.8;
      aim.z = player.z + Math.sin(angle) * 3.8;
      return d < 8 ? 4 : 9;
    }
    if (playerSpeed > 6) {
      const fx = pv.x / playerSpeed;
      const fz = pv.z / playerSpeed;
      if (brain.slot === 1) {
        aim.x += -fz * 5;
        aim.z += fx * 5;
      } else if (brain.slot === 2) {
        aim.x += fz * 5;
        aim.z += -fx * 5;
      } else if (brain.slot === 3) {
        aim.x += fx * 12;
        aim.z += fz * 12;
      }
    }
    return clamp(playerSpeed + 3 + d * 0.5, 6, top);
  }

  private followRoute(cop: Vehicle, brain: CopBrain, player: Vec2, dt: number): void {
    brain.replanIn -= dt;
    if (brain.replanIn <= 0 || brain.route.length === 0) {
      brain.route = findRoute(this.ctx.state.world, cop.pos, player);
      brain.routeIdx = Math.min(1, brain.route.length - 1);
      brain.replanIn = 1.5 + this.ctx.rng.next() * 0.5;
    }
    const last = brain.route.length - 1;
    while (brain.routeIdx < last && dist(cop.pos, brain.route[brain.routeIdx]!) < 10) brain.routeIdx++;
    const wp = brain.route[brain.routeIdx] ?? player;
    this.aim.x = wp.x;
    this.aim.z = wp.z;
  }

  private playerVel(): Vec2 {
    const v = this.ctx.playerVehicle();
    return v ? v.vel : { x: 0, z: 0 };
  }

  /** Update how long the player has been out of sight; once long enough, heat cools. */
  private refreshVisibility(cops: Vehicle[]): void {
    const { state } = this.ctx;
    const p = state.player.pos;
    let seen = false;
    for (const cop of cops) {
      const d = dist(cop.pos, p);
      if (d < CLOSE_RANGE || (d < VIEW_RANGE && lineOfSight(this.ctx.collision, cop.pos.x, cop.pos.z, p.x, p.z))) {
        seen = true;
        break;
      }
    }
    if (seen) state.player.unseenFor = 0;
    this.seen = seen;
  }

  private trackEscape(dt: number): void {
    const player = this.ctx.state.player;
    if (!this.seen) player.unseenFor += dt;
    const stars = Math.ceil(player.heat);
    const needed = 6 + 1.2 * stars;
    if (player.unseenFor > needed) this.heat.cool(COOL_RATE * dt);
  }

  private checkSpeedingPast(cops: Vehicle[]): void {
    const car = this.ctx.playerVehicle();
    const t = this.ctx.state.time;
    if (!car || speedOf(car) < 28 || t - this.speedingAt < 4) return;
    if (cops.some((c) => dist(c.pos, car.pos) < 22)) {
      this.speedingAt = t;
      this.heat.add(0.5, 'speeding past police');
    }
  }

  private processImpacts(): void {
    const { state, impacts } = this.ctx;
    const playerCar = this.ctx.playerVehicle();
    if (!playerCar) return;
    for (const imp of impacts) {
      const other = imp.vehicle === playerCar ? imp.other : imp.other === playerCar ? imp.vehicle : null;
      if (!other) continue;
      if (other.role === 'police') {
        if (imp.speed > 3 && state.time - this.rammedAt > 1.5) {
          this.rammedAt = state.time;
          this.heat.add(imp.speed > 12 ? 1 : 0.5, 'rammed a police car');
        }
      } else if (imp.speed > 12 && state.time - this.reckless > 3 && this.copsNear(playerCar.pos, 35).length > 0) {
        this.reckless = state.time;
        this.heat.add(0.25, 'reckless driving near police');
      }
    }
  }

  private checkBust(cops: Vehicle[], dt: number): void {
    const { state } = this.ctx;
    const car = this.ctx.playerVehicle();
    let caught = false;
    if (car) {
      caught = speedOf(car) < 2 && cops.some((c) => dist(c.pos, car.pos) < 6);
    } else {
      const p = state.player.pos;
      caught = cops.some((c) => distToVehicle(c, p.x, p.z) < 2);
    }
    this.bustTimer = caught ? this.bustTimer + dt : Math.max(0, this.bustTimer - dt * 2);
    if (this.bustTimer >= (car ? BUST_TIME_VEHICLE : BUST_TIME_FOOT)) this.bust();
  }

  /** The player is arrested: fined 10%, heat cleared, car impounded, back on foot at police HQ. */
  private bust(): void {
    const { state } = this.ctx;
    const player = state.player;
    this.bustTimer = 0;
    addCash(this.ctx, -Math.floor(player.cash * 0.1), 'busted: fined by the courts');
    this.heat.set(0, 'busted', 'busted');
    const car = this.ctx.playerVehicle();
    if (car) this.ctx.removeVehicle(car.id);
    const hq = state.world.landmarks.find((l) => l.id === 'police_hq')!;
    const spot = sidewalkNear(state.world, hq.pos);
    player.mode = 'foot';
    player.vehicleId = null;
    player.pos = { x: spot.x, z: spot.z };
    player.busted = true;
    player.unseenFor = 0;
    this.bustedFor = BUSTED_SCREEN_TIME;
  }
}
