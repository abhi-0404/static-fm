/**
 * Autopilot: produces InputState for the player so bots, tests and an attract-mode demo can drive the city.
 * On foot it walks to the nearest car and takes it; in a car it follows the road route to the goal,
 * keeps right, slows for corners and traffic, and backs out when stuck.
 */
import { distToVehicle } from './collision';
import { driveToward, obstacleAhead } from './drive';
import { dist, normalize } from './math';
import { findRoute } from './nav';
import { type InputState, NO_INPUT, type SimApi, type Vec2, type Vehicle } from './types';
import { type DriveInput, speedOf } from './vehicle';

export interface AutopilotOptions {
  /** Target cruise speed on straights, m/s. */
  cruise?: number;
  /** Distance to the goal at which `arrived` becomes true, m. */
  arriveRadius?: number;
  /** Never take police cars (default true). */
  avoidPolice?: boolean;
}

const REPLAN_TICKS = 90;
const WAYPOINT_REACHED = 9;
const LANE_OFFSET = 2.4;
const STUCK_SECONDS = 1;
const REVERSE_SECONDS = 1.1;
/** Give up on a car the bot cannot reach on foot after this many seconds without progress. */
const WALK_GIVE_UP = 2.5;

export class Autopilot {
  private goal: Vec2 | null = null;
  private route: Vec2[] = [];
  private routeIdx = 0;
  private ticksSincePlan = REPLAN_TICKS;
  private stuckFor = 0;
  private reverseFor = 0;
  private walkTarget: Vehicle | null = null;
  private walkProgress = { x: 0, z: 0, t: 0 };
  private readonly ignored = new Map<number, number>();
  private readonly drive: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  private readonly cruise: number;
  private readonly arriveRadius: number;
  private readonly avoidPolice: boolean;

  constructor(
    private readonly sim: SimApi,
    options: AutopilotOptions = {},
  ) {
    this.cruise = options.cruise ?? 22;
    this.arriveRadius = options.arriveRadius ?? 8;
    this.avoidPolice = options.avoidPolice ?? true;
  }

  /** Set (or clear with null) where to go. */
  setGoal(goal: Vec2 | null): void {
    this.goal = goal ? { x: goal.x, z: goal.z } : null;
    this.ticksSincePlan = REPLAN_TICKS;
  }

  /** True when a goal is set. */
  get hasGoal(): boolean {
    return this.goal !== null;
  }

  /** True once the player is within `arriveRadius` of the goal. */
  get arrived(): boolean {
    return this.goal !== null && dist(this.sim.state.player.pos, this.goal) <= this.arriveRadius;
  }

  /** Input for the next step. Call once per sim step. */
  next(): InputState {
    const { player } = this.sim.state;
    if (!this.goal || player.busted) return NO_INPUT;
    const car = player.vehicleId === null ? null : (this.sim.state.vehicles.find((v) => v.id === player.vehicleId) ?? null);
    return car ? this.driveCar(car, this.goal) : this.walkToCar();
  }

  private driveCar(car: Vehicle, goal: Vec2): InputState {
    const dt = 1 / 60;
    this.walkTarget = null;
    if (++this.ticksSincePlan >= REPLAN_TICKS) this.plan(car, goal);
    const speed = speedOf(car);
    const final = this.route.length - 1;
    while (this.routeIdx < final && dist(car.pos, this.route[this.routeIdx]!) < WAYPOINT_REACHED) this.routeIdx++;
    const target = this.laneTarget(car);
    const toGoal = dist(car.pos, goal);
    let desired = Math.min(this.cruise, 3 + toGoal * 0.6);
    desired = Math.min(desired, this.cornerSpeed(car));
    const ahead = obstacleAhead(car, this.sim.state.vehicles, 10 + speed * 1.2);
    if (ahead) desired = Math.min(desired, Math.max(2.5, ahead.speed + (ahead.gap - 5) * 0.8));

    driveToward(car, target, desired, this.drive);
    this.stuckFor = speed < 1 && desired > 3 ? this.stuckFor + dt : 0;
    if (this.stuckFor > STUCK_SECONDS) {
      this.stuckFor = 0;
      this.reverseFor = REVERSE_SECONDS;
    }
    if (this.reverseFor > 0) {
      this.reverseFor -= dt;
      this.drive.throttle = 0;
      this.drive.brake = 1;
      this.drive.steer = -this.drive.steer;
    }
    return { ...NO_INPUT, throttle: this.drive.throttle, brake: this.drive.brake, steer: this.drive.steer, handbrake: false };
  }

  private plan(car: Vehicle, goal: Vec2): void {
    this.ticksSincePlan = 0;
    this.route = findRoute(this.sim.state.world, car.pos, goal);
    this.routeIdx = Math.min(1, this.route.length - 1);
  }

  /** Waypoint shifted into the right-hand lane (except the final point, which is the goal itself). */
  private laneTarget(car: Vehicle): Vec2 {
    const wp = this.route[this.routeIdx] ?? this.goal!;
    if (this.routeIdx >= this.route.length - 1) return wp;
    const from = this.route[this.routeIdx - 1] ?? car.pos;
    const d = normalize(wp.x - from.x, wp.z - from.z);
    return { x: wp.x - d.z * LANE_OFFSET, z: wp.z + d.x * LANE_OFFSET };
  }

  /** Slow down ahead of a sharp turn in the route. */
  private cornerSpeed(car: Vehicle): number {
    const wp = this.route[this.routeIdx];
    const nxt = this.route[this.routeIdx + 1];
    if (!wp || !nxt) return this.cruise;
    const turn = Math.abs(Math.atan2(nxt.z - wp.z, nxt.x - wp.x) - Math.atan2(wp.z - car.pos.z, wp.x - car.pos.x));
    const sharp = Math.min(turn, Math.PI * 2 - turn);
    return sharp > 0.5 ? 7 + dist(car.pos, wp) * 0.25 : this.cruise;
  }

  /** On foot: sprint to the closest usable car and press interact when close. */
  private walkToCar(): InputState {
    const { state } = this.sim;
    const p = state.player.pos;
    const target = this.pickCar();
    if (!target) return NO_INPUT;
    if (distToVehicle(target, p.x, p.z) < 2.6) return { ...NO_INPUT, interact: true };
    this.trackWalkProgress(target);
    const d = normalize(target.pos.x - p.x, target.pos.z - p.z);
    return { ...NO_INPUT, moveX: d.x, moveZ: d.z, sprint: true };
  }

  private pickCar(): Vehicle | null {
    const { state } = this.sim;
    const p = state.player.pos;
    if (this.walkTarget && state.vehicles.includes(this.walkTarget)) return this.walkTarget;
    let best: Vehicle | null = null;
    let bestD = Infinity;
    for (const v of state.vehicles) {
      if (v.role === 'player' || (this.avoidPolice && v.role === 'police')) continue;
      if ((this.ignored.get(v.id) ?? -1) > state.time) continue;
      const d = dist(v.pos, p);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    this.walkTarget = best;
    this.walkProgress = { x: p.x, z: p.z, t: state.time };
    return best;
  }

  /** If walking makes no progress (a building is in the way), ignore that car for a while and pick another. */
  private trackWalkProgress(target: Vehicle): void {
    const { state } = this.sim;
    const p = state.player.pos;
    if (state.time - this.walkProgress.t < WALK_GIVE_UP) return;
    if (dist(p, this.walkProgress) < 1.5) {
      this.ignored.set(target.id, state.time + 30);
      this.walkTarget = null;
    }
    this.walkProgress = { x: p.x, z: p.z, t: state.time };
  }
}
