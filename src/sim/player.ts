/** The player: walking, sprinting, and getting into / out of cars. */
import { distToVehicle, pointInBuilding, pushOutOfVehicle, resolveFootStatic } from './collision';
import type { SimContext } from './context';
import { clamp } from './math';
import type { PoliceSystem } from './police';
import type { InputState, Vec2, Vehicle } from './types';
import { colorName } from './vehicleModels';
import { stepVehicleDynamics } from './vehicle';

const WALK_SPEED = 4;
const SPRINT_SPEED = 7;
const FOOT_RADIUS = 0.4;
/** Reach of the interact key, measured from the player to the car body. */
const ENTER_RANGE = 3.5;

export class PlayerController {
  private readonly footVel: Vec2 = { x: 0, z: 0 };

  constructor(
    private readonly ctx: SimContext,
    private readonly police: PoliceSystem,
  ) {}

  /** Apply one step of player input: enter/exit on interact, then drive or walk. */
  update(input: InputState, dt: number): void {
    if (input.interact) {
      if (this.ctx.state.player.mode === 'vehicle') this.exitVehicle();
      else this.enterNearestVehicle();
    }
    const car = this.ctx.playerVehicle();
    if (car) {
      stepVehicleDynamics(car, { throttle: input.throttle, brake: input.brake, steer: input.steer, handbrake: input.handbrake }, dt);
    } else {
      this.walk(input, dt);
    }
  }

  /** Keep the player's position and heading glued to the car after it has moved. */
  syncToVehicle(): void {
    const car = this.ctx.playerVehicle();
    if (!car) return;
    const p = this.ctx.state.player;
    p.pos.x = car.pos.x;
    p.pos.z = car.pos.z;
    p.heading = car.heading;
  }

  /** Teleport on foot or in the current car; clears momentum. */
  teleport(pos: Vec2): void {
    const p = this.ctx.state.player;
    const car = this.ctx.playerVehicle();
    p.pos = { x: pos.x, z: pos.z };
    this.footVel.x = 0;
    this.footVel.z = 0;
    if (car) {
      car.pos.x = pos.x;
      car.pos.z = pos.z;
      car.vel.x = 0;
      car.vel.z = 0;
      car.angVel = 0;
    }
    this.ctx.reindex();
  }

  private walk(input: InputState, dt: number): void {
    const p = this.ctx.state.player;
    let mx = clamp(input.moveX, -1, 1);
    let mz = clamp(input.moveZ, -1, 1);
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }
    const speed = input.sprint ? SPRINT_SPEED : WALK_SPEED;
    const k = Math.min(1, 14 * dt);
    this.footVel.x += (mx * speed - this.footVel.x) * k;
    this.footVel.z += (mz * speed - this.footVel.z) * k;
    p.pos.x += this.footVel.x * dt;
    p.pos.z += this.footVel.z * dt;
    resolveFootStatic(this.ctx.collision, p.pos, FOOT_RADIUS);
    for (const v of this.ctx.vehiclesNear(p.pos.x, p.pos.z, 5)) pushOutOfVehicle(v, p.pos, FOOT_RADIUS);
    if (Math.hypot(this.footVel.x, this.footVel.z) > 0.4) p.heading = Math.atan2(this.footVel.z, this.footVel.x);
  }

  private enterNearestVehicle(): void {
    const { state, events } = this.ctx;
    const p = state.player;
    let best: Vehicle | null = null;
    let bestD = ENTER_RANGE;
    for (const v of this.ctx.vehiclesNear(p.pos.x, p.pos.z, ENTER_RANGE + 6)) {
      if (v.role === 'player') continue;
      const d = distToVehicle(v, p.pos.x, p.pos.z);
      if (d <= bestD) {
        best = v;
        bestD = d;
      }
    }
    if (!best) return;
    const wasRole = best.role;
    const stolen = wasRole === 'traffic' || wasRole === 'parked' || wasRole === 'police';
    best.role = 'player';
    best.sirenOn = false;
    p.mode = 'vehicle';
    p.vehicleId = best.id;
    p.pos = { x: best.pos.x, z: best.pos.z };
    p.heading = best.heading;
    state.stats.carsTaken++;
    events.emit({ type: 'car_taken', t: state.time, model: best.model.name, color: colorName(best.color), street: state.street, stolen });
    if (stolen) this.police.reportCarTheft(best, wasRole === 'police');
  }

  private exitVehicle(): void {
    const { state, events } = this.ctx;
    const car = this.ctx.playerVehicle();
    if (!car) return;
    const fx = Math.cos(car.heading);
    const fz = Math.sin(car.heading);
    const reach = car.model.width / 2 + 0.9;
    let spot = { x: car.pos.x + fz * reach, z: car.pos.z - fx * reach };
    if (pointInBuilding(this.ctx.collision, spot.x, spot.z)) spot = { x: car.pos.x - fz * reach, z: car.pos.z + fx * reach };
    car.role = 'abandoned';
    const p = state.player;
    p.mode = 'foot';
    p.vehicleId = null;
    p.pos = spot;
    this.footVel.x = 0;
    this.footVel.z = 0;
    resolveFootStatic(this.ctx.collision, p.pos, FOOT_RADIUS);
    events.emit({ type: 'car_exited', t: state.time, model: car.model.name, street: state.street });
  }
}
