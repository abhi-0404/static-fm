/** Small 2D math helpers shared by the simulation modules. Pure functions, no allocation in the hot ones. */
import type { Rect, Vec2 } from './types';

export const TAU = Math.PI * 2;

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Wrap an angle to [-PI, PI). */
export function wrapAngle(a: number): number {
  let r = (a + Math.PI) % TAU;
  if (r < 0) r += TAU;
  return r - Math.PI;
}

/** Signed shortest rotation from angle `from` to angle `to`. */
export function angleDelta(from: number, to: number): number {
  return wrapAngle(to - from);
}

export function distXZ(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

export function pointInRect(r: Rect, x: number, z: number): boolean {
  return x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
}

/** Distance from a point to a rectangle (0 when inside). */
export function distToRect(r: Rect, x: number, z: number): number {
  const dx = Math.max(r.minX - x, 0, x - r.maxX);
  const dz = Math.max(r.minZ - z, 0, z - r.maxZ);
  return Math.hypot(dx, dz);
}

export function rectCenter(r: Rect): Vec2 {
  return { x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 };
}

export function insetRect(r: Rect, m: number): Rect {
  return { minX: r.minX + m, minZ: r.minZ + m, maxX: r.maxX - m, maxZ: r.maxZ - m };
}

/** Unit vector of (x, z), or (1, 0) for a zero vector. */
export function normalize(x: number, z: number): Vec2 {
  const l = Math.hypot(x, z);
  return l < 1e-9 ? { x: 1, z: 0 } : { x: x / l, z: z / l };
}

/** Finite check used by sanity tests and defensive guards. */
export function isFiniteVec(v: Vec2): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.z);
}
