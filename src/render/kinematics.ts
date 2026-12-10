import type { Vehicle, Vec2 } from '../sim/types';

/** Ground speed in m/s. */
export function speedOf(v: { vel: Vec2 }): number {
  return Math.hypot(v.vel.x, v.vel.z);
}

/** Speed along the vehicle's forward axis (negative when reversing). */
export function forwardSpeed(v: Pick<Vehicle, 'vel' | 'heading'>): number {
  return v.vel.x * Math.cos(v.heading) + v.vel.z * Math.sin(v.heading);
}

/** Sideways velocity in the vehicle frame (m/s); large values mean the car is drifting. */
export function lateralSlip(v: Pick<Vehicle, 'vel' | 'heading'>): number {
  return -v.vel.x * Math.sin(v.heading) + v.vel.z * Math.cos(v.heading);
}

/** Wrap an angle into (-PI, PI]. */
export function wrapAngle(a: number): number {
  const twoPi = Math.PI * 2;
  let r = a % twoPi;
  if (r > Math.PI) r -= twoPi;
  else if (r <= -Math.PI) r += twoPi;
  return r;
}

/** Shortest-path angle interpolation. */
export function lerpAngle(a: number, b: number, t: number): number {
  return a + wrapAngle(b - a) * t;
}

/** Frame-rate independent exponential smoothing factor for `rate` (1/s). */
export function damp(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}
