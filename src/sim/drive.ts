/** Shared steering/speed controller for every computer-driven car (traffic, police, autopilot). */
import { angleDelta, clamp } from './math';
import type { Vec2, Vehicle } from './types';
import { type DriveInput, forwardSpeed } from './vehicle';

/**
 * Fill `out` with the controls that steer `v` toward `target` at roughly `desiredSpeed` (m/s, >= 0).
 * Slows for sharp turns, brakes to match speed, and backs out when the target is behind a slow car.
 */
export function driveToward(v: Vehicle, target: Vec2, desiredSpeed: number, out: DriveInput): void {
  const dx = target.x - v.pos.x;
  const dz = target.z - v.pos.z;
  const err = angleDelta(v.heading, Math.atan2(dz, dx));
  const vf = forwardSpeed(v);
  out.handbrake = false;

  if (Math.abs(err) > 2.3 && vf < 3 && desiredSpeed > 1) {
    // Target is behind us: reverse with opposite lock to swing the nose around.
    out.throttle = 0;
    out.brake = 1;
    out.steer = err > 0 ? -1 : 1;
    return;
  }

  const absErr = Math.abs(err);
  const cornerLimit = absErr > 0.45 ? clamp(1 - (absErr - 0.45) * 0.6, 0.3, 1) : 1;
  const want = desiredSpeed * cornerLimit;
  out.steer = clamp(err * 2.2, -1, 1);
  if (vf < want - 0.5) {
    out.throttle = clamp((want - vf) / 3, 0.15, 1);
    out.brake = 0;
  } else if (vf > want + 1 && vf > 1) {
    out.throttle = 0;
    out.brake = clamp((vf - want) / 8, 0.2, 1);
  } else {
    out.throttle = want > 0.5 ? 0.15 : 0;
    out.brake = 0;
  }
}

/**
 * Distance to the nearest other vehicle roughly ahead in the car's lane, and its speed along our heading.
 * Returns null when the lane is clear within `range` metres.
 */
export function obstacleAhead(
  v: Vehicle,
  others: readonly Vehicle[],
  range: number,
  halfLane = 2.1,
): { gap: number; speed: number } | null {
  const fx = Math.cos(v.heading);
  const fz = Math.sin(v.heading);
  let best: { gap: number; speed: number } | null = null;
  for (const o of others) {
    if (o === v) continue;
    const dx = o.pos.x - v.pos.x;
    const dz = o.pos.z - v.pos.z;
    const along = dx * fx + dz * fz;
    if (along < 0.5 || along > range + o.model.length / 2) continue;
    const lateral = Math.abs(-dx * fz + dz * fx);
    if (lateral > halfLane + o.model.width / 2) continue;
    const gap = along - (v.model.length + o.model.length) / 2;
    if (!best || gap < best.gap) best = { gap, speed: o.vel.x * fx + o.vel.z * fz };
  }
  return best;
}
