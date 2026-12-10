/**
 * Arcade vehicle physics. One body: forward force, speed-dependent steering, lateral grip that the handbrake
 * releases for drifts, simple airborne arcs, and impact damage. Designed to feel snappy rather than realistic.
 */
import { clamp } from './math';
import type { Vec2, Vehicle, VehicleModel, VehicleRole } from './types';

/** What a driver (human or AI) asks of the car for one step. */
export interface DriveInput {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
}

export const IDLE_INPUT: Readonly<DriveInput> = Object.freeze({ throttle: 0, brake: 0, steer: 0, handbrake: false });

const GRAVITY = 24;
const MAX_WHEEL_LOCK = 0.62;
/** How fast the steering wheel moves, in full-locks per second. */
const STEER_RATE = 7;
/** Minimum forward speed (m/s) at which a ramp launches a car. */
export const RAMP_MIN_SPEED = 15;

export function createVehicle(id: number, model: VehicleModel, color: string, role: VehicleRole, pos: Vec2, heading: number): Vehicle {
  return {
    id,
    model,
    color,
    role,
    pos: { x: pos.x, z: pos.z },
    heading,
    vel: { x: 0, z: 0 },
    angVel: 0,
    steer: 0,
    damage: 0,
    airY: 0,
    airVelY: 0,
    sirenOn: false,
  };
}

export function forwardSpeed(v: Vehicle): number {
  return v.vel.x * Math.cos(v.heading) + v.vel.z * Math.sin(v.heading);
}

export function speedOf(v: Vehicle): number {
  return Math.hypot(v.vel.x, v.vel.z);
}

export function isAirborne(v: Vehicle): boolean {
  return v.airY > 0 || v.airVelY !== 0;
}

/** Top speed after damage: a wrecked car limps at 60%. */
export function effectiveMaxSpeed(v: Vehicle): number {
  return v.model.maxSpeed * (1 - 0.4 * v.damage);
}

/** Add impact damage. `speed` is the closing speed along the impact normal in m/s. */
export function applyImpactDamage(v: Vehicle, speed: number, factor = 1): void {
  v.damage = clamp(v.damage + Math.max(0, speed - 3.5) * 0.012 * factor, 0, 1);
}

/** Throw a car into the air (ramps). */
export function launchVehicle(v: Vehicle, speed: number): void {
  if (isAirborne(v)) return;
  v.airVelY = Math.min(11, 3.5 + 0.2 * speed);
  v.airY = 0.01;
}

/** Update velocity, heading and height for one step, then move the car (no collision). */
export function stepVehicle(v: Vehicle, input: DriveInput, dt: number): void {
  stepVehicleDynamics(v, input, dt);
  v.pos.x += v.vel.x * dt;
  v.pos.z += v.vel.z * dt;
}

/** Update velocity, heading and height for one step without moving the car, so callers can substep collisions. */
export function stepVehicleDynamics(v: Vehicle, input: DriveInput, dt: number): void {
  const m = v.model;
  stepHeight(v, dt);
  v.steer += clamp(clamp(input.steer, -1, 1) - v.steer, -STEER_RATE * dt, STEER_RATE * dt);
  if (isAirborne(v)) {
    v.heading += v.angVel * dt;
    v.angVel *= 1 - Math.min(1, 0.5 * dt);
    return;
  }

  const fx0 = Math.cos(v.heading);
  const fz0 = Math.sin(v.heading);
  const vf0 = v.vel.x * fx0 + v.vel.z * fz0;
  const speedAbs = Math.abs(vf0);

  // Yaw: limited by steering geometry at low speed and by lateral grip at high speed.
  const wheelBase = m.length * 0.6;
  const geometric = (speedAbs / wheelBase) * Math.tan(MAX_WHEEL_LOCK);
  const gripLimited = (m.grip * 2) / Math.max(speedAbs, 1);
  let yawMax = Math.min(geometric, gripLimited);
  if (input.handbrake) yawMax = Math.min(geometric, yawMax * 1.5);
  const targetYaw = v.steer * yawMax * (vf0 >= -0.3 ? 1 : -1);
  v.angVel += (targetYaw - v.angVel) * Math.min(1, 12 * dt);
  v.heading += v.angVel * dt;

  // Re-express the world velocity in the new heading: whatever the car did not turn with becomes lateral slip.
  const fx = Math.cos(v.heading);
  const fz = Math.sin(v.heading);
  let vf = v.vel.x * fx + v.vel.z * fz;
  let vl = -v.vel.x * fz + v.vel.z * fx;

  vf = longitudinal(v, input, vf, dt);
  if (input.handbrake && vf > 0) vf = Math.max(0, vf - 14 * dt);

  // Lateral grip: slip bleeds off quickly, slowly with the handbrake. A little of it is kept as forward speed.
  const gripRate = input.handbrake ? 1.6 : m.grip * 1.5;
  const kept = vl * Math.exp(-gripRate * dt);
  const lost = Math.abs(vl) - Math.abs(kept);
  vl = kept;
  if (vf > 1 && vf < effectiveMaxSpeed(v)) vf += lost * 0.3;

  v.vel.x = fx * vf - fz * vl;
  v.vel.z = fz * vf + fx * vl;
}

function longitudinal(v: Vehicle, input: DriveInput, vfIn: number, dt: number): number {
  const m = v.model;
  const maxV = effectiveMaxSpeed(v);
  const accel = m.accel * (1 - 0.35 * v.damage);
  const brakeDecel = m.grip * 3.2;
  const throttle = clamp(input.throttle, 0, 1);
  const brake = clamp(input.brake, 0, 1);
  let vf = vfIn;
  if (brake > 0.05) {
    if (vf > 0.8) vf = Math.max(0, vf - brakeDecel * brake * dt);
    else vf = Math.max(-Math.min(maxV * 0.3, 14), vf - accel * 0.6 * brake * dt);
  } else if (throttle > 0.02) {
    if (vf < -0.8) vf = Math.min(0, vf + brakeDecel * throttle * dt);
    else if (vf < maxV) {
      const taper = clamp((1 - vf / maxV) * 3, 0.05, 1);
      vf = Math.min(maxV, vf + accel * taper * throttle * dt);
    } else vf = Math.max(maxV, vf - 8 * dt);
  } else {
    const decel = 1.6 + 0.0012 * vf * vf;
    vf = Math.sign(vf) * Math.max(0, Math.abs(vf) - decel * dt);
  }
  return vf;
}

function stepHeight(v: Vehicle, dt: number): void {
  if (!isAirborne(v)) return;
  v.airVelY -= GRAVITY * dt;
  v.airY += v.airVelY * dt;
  if (v.airY <= 0) {
    if (v.airVelY < -10) applyImpactDamage(v, -v.airVelY, 0.5);
    v.airY = 0;
    v.airVelY = 0;
    v.vel.x *= 0.97;
    v.vel.z *= 0.97;
  }
}
