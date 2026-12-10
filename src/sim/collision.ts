/**
 * Static collision: vehicles (three-circle body) and walkers (single circle) against buildings, world bounds and water.
 * Movement is substepped so a car at top speed cannot tunnel through a wall. Responses slide along surfaces.
 */
import { clamp, pointInRect } from './math';
import { RectGrid } from './spatial';
import type { Rect, Vec2, Vehicle, WorldMap } from './types';

export interface CollisionContext {
  world: WorldMap;
  grid: RectGrid;
  rects: Rect[];
  /** Reused query buffer. */
  scratch: number[];
}

/** Result of resolving a vehicle against the static world. `speed` is the strongest closing speed this call. */
export interface StaticHit {
  speed: number;
  kind: 'building' | 'wall';
  nx: number;
  nz: number;
}

/** Largest distance a vehicle may travel per collision substep (metres). Smaller than any wall is thick. */
const MAX_SUBSTEP = 0.5;
const RESTITUTION = 0.2;
const WALL_FRICTION = 0.985;
/** Positions of the three body circles along the car axis, in units of the circle offset. */
export const CIRCLE_SLOTS: readonly number[] = [1, 0, -1];

export function createCollisionContext(world: WorldMap): CollisionContext {
  const rects = world.buildings.map((b) => b.rect);
  return { world, grid: new RectGrid(world.bounds, 32, rects), rects, scratch: [] };
}

/** Radius of the three body circles, and their spacing along the car's axis. */
export function bodyShape(v: Vehicle): { radius: number; offset: number } {
  const radius = (v.model.width / 2) * 1.02;
  return { radius, offset: Math.max(0, v.model.length / 2 - radius) };
}

interface Contact {
  nx: number;
  nz: number;
  pen: number;
}

const contact: Contact = { nx: 0, nz: 0, pen: 0 };
/** Number of contacts resolved so far; lets a resolve loop notice that a pass touched nothing. */
let contactCount = 0;

/** Circle against rectangle. Fills the shared `contact` (normal points out of the rect) when they overlap. */
function circleVsRect(cx: number, cz: number, r: number, rect: Rect): boolean {
  const px = clamp(cx, rect.minX, rect.maxX);
  const pz = clamp(cz, rect.minZ, rect.maxZ);
  const dx = cx - px;
  const dz = cz - pz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return false;
  if (d2 > 1e-12) {
    const d = Math.sqrt(d2);
    contact.nx = dx / d;
    contact.nz = dz / d;
    contact.pen = r - d;
    return true;
  }
  // Centre is inside the rect: leave through the nearest face.
  const left = cx - rect.minX;
  const right = rect.maxX - cx;
  const top = cz - rect.minZ;
  const bottom = rect.maxZ - cz;
  const m = Math.min(left, right, top, bottom);
  contact.nx = m === left ? -1 : m === right ? 1 : 0;
  contact.nz = m === top ? -1 : m === bottom ? 1 : 0;
  if (contact.nx !== 0) contact.nz = 0;
  contact.pen = m + r;
  return true;
}

export function isInWater(world: WorldMap, x: number, z: number): boolean {
  for (const w of world.water) if (pointInRect(w, x, z)) return true;
  return false;
}

export function pointInBuilding(ctx: CollisionContext, x: number, z: number): boolean {
  ctx.grid.query(x, z, x, z, ctx.scratch);
  for (const i of ctx.scratch) if (pointInRect(ctx.rects[i]!, x, z)) return true;
  return false;
}

/** True if no building blocks the straight line between two points (sampled every 4 m). */
export function lineOfSight(ctx: CollisionContext, ax: number, az: number, bx: number, bz: number): boolean {
  const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 4);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (pointInBuilding(ctx, ax + (bx - ax) * t, az + (bz - az) * t)) return false;
  }
  return true;
}

/**
 * Push a vehicle out of buildings and back inside the world bounds, reflecting its velocity along the contact normal.
 * Returns the strongest impact, or null if nothing was touched.
 */
export function resolveVehicleStatic(ctx: CollisionContext, v: Vehicle): StaticHit | null {
  const { radius, offset } = bodyShape(v);
  const b = ctx.world.bounds;
  let hit: StaticHit | null = null;
  for (let pass = 0; pass < 2; pass++) {
    const contactsBefore = contactCount;
    const fx = Math.cos(v.heading);
    const fz = Math.sin(v.heading);
    const reach = offset + radius + 0.2;
    ctx.grid.query(v.pos.x - reach, v.pos.z - reach, v.pos.x + reach, v.pos.z + reach, ctx.scratch);
    for (const mult of CIRCLE_SLOTS) {
      const cx = v.pos.x + fx * offset * mult;
      const cz = v.pos.z + fz * offset * mult;
      if (cx - radius < b.minX) hit = bounce(v, cx, cz, 1, 0, b.minX - (cx - radius), 'wall', hit);
      else if (cx + radius > b.maxX) hit = bounce(v, cx, cz, -1, 0, cx + radius - b.maxX, 'wall', hit);
      if (cz - radius < b.minZ) hit = bounce(v, cx, cz, 0, 1, b.minZ - (cz - radius), 'wall', hit);
      else if (cz + radius > b.maxZ) hit = bounce(v, cx, cz, 0, -1, cz + radius - b.maxZ, 'wall', hit);
      for (const i of ctx.scratch) {
        if (circleVsRect(cx, cz, radius, ctx.rects[i]!)) hit = bounce(v, cx, cz, contact.nx, contact.nz, contact.pen, 'building', hit);
      }
    }
    if (contactCount === contactsBefore) break;
  }
  return hit;
}

function bounce(
  v: Vehicle,
  cx: number,
  cz: number,
  nx: number,
  nz: number,
  pen: number,
  kind: StaticHit['kind'],
  prev: StaticHit | null,
): StaticHit {
  contactCount++;
  v.pos.x += nx * pen;
  v.pos.z += nz * pen;
  const vn = v.vel.x * nx + v.vel.z * nz;
  let speed = 0;
  if (vn < 0) {
    speed = -vn;
    v.vel.x -= (1 + RESTITUTION) * vn * nx;
    v.vel.z -= (1 + RESTITUTION) * vn * nz;
    const vn2 = v.vel.x * nx + v.vel.z * nz;
    const tx = v.vel.x - nx * vn2;
    const tz = v.vel.z - nz * vn2;
    v.vel.x = nx * vn2 + tx * WALL_FRICTION;
    v.vel.z = nz * vn2 + tz * WALL_FRICTION;
    // A hit off-centre twists the car; the lever arm is the contact point relative to the car centre.
    const lever = (cx - v.pos.x) * nz - (cz - v.pos.z) * nx;
    v.angVel = clamp(v.angVel + lever * speed * 0.05, -4, 4);
  }
  if (prev && prev.speed >= speed) return prev;
  return { speed, kind, nx, nz };
}

/**
 * Move a vehicle by its velocity for `dt`, in substeps no longer than MAX_SUBSTEP metres,
 * resolving static collisions after each. Returns the strongest impact of the whole move.
 */
export function moveVehicle(ctx: CollisionContext, v: Vehicle, dt: number): StaticHit | null {
  const speed = Math.hypot(v.vel.x, v.vel.z);
  const steps = clamp(Math.ceil((speed * dt) / MAX_SUBSTEP), 1, 8);
  let strongest: StaticHit | null = null;
  for (let i = 0; i < steps; i++) {
    v.pos.x += (v.vel.x * dt) / steps;
    v.pos.z += (v.vel.z * dt) / steps;
    const hit = resolveVehicleStatic(ctx, v);
    if (hit && (!strongest || hit.speed > strongest.speed)) strongest = hit;
  }
  return strongest;
}

/** Keep a walker (circle) out of buildings, water and the world edge. */
export function resolveFootStatic(ctx: CollisionContext, pos: Vec2, radius: number): void {
  const b = ctx.world.bounds;
  for (let pass = 0; pass < 2; pass++) {
    pos.x = clamp(pos.x, b.minX + radius, b.maxX - radius);
    pos.z = clamp(pos.z, b.minZ + radius, b.maxZ - radius);
    ctx.grid.query(pos.x - radius, pos.z - radius, pos.x + radius, pos.z + radius, ctx.scratch);
    for (const i of ctx.scratch) {
      if (circleVsRect(pos.x, pos.z, radius, ctx.rects[i]!)) {
        pos.x += contact.nx * contact.pen;
        pos.z += contact.nz * contact.pen;
      }
    }
    for (const w of ctx.world.water) {
      if (circleVsRect(pos.x, pos.z, radius, w)) {
        pos.x += contact.nx * contact.pen;
        pos.z += contact.nz * contact.pen;
      }
    }
  }
}

/** Distance from a point to the car's body rectangle (0 when touching or inside). */
export function distToVehicle(v: Vehicle, x: number, z: number): number {
  const fx = Math.cos(v.heading);
  const fz = Math.sin(v.heading);
  const dx = x - v.pos.x;
  const dz = z - v.pos.z;
  const lx = Math.abs(dx * fx + dz * fz) - v.model.length / 2;
  const lz = Math.abs(-dx * fz + dz * fx) - v.model.width / 2;
  return Math.hypot(Math.max(lx, 0), Math.max(lz, 0));
}

/** Shove a walker out of a car body so the player cannot stand inside parked cars. */
export function pushOutOfVehicle(v: Vehicle, pos: Vec2, radius: number): void {
  const fx = Math.cos(v.heading);
  const fz = Math.sin(v.heading);
  const dx = pos.x - v.pos.x;
  const dz = pos.z - v.pos.z;
  let lx = dx * fx + dz * fz;
  let lz = -dx * fz + dz * fx;
  const hl = v.model.length / 2 + radius;
  const hw = v.model.width / 2 + radius;
  if (Math.abs(lx) >= hl || Math.abs(lz) >= hw) return;
  if (hl - Math.abs(lx) < hw - Math.abs(lz)) lx = (lx >= 0 ? 1 : -1) * hl;
  else lz = (lz >= 0 ? 1 : -1) * hw;
  pos.x = v.pos.x + fx * lx - fz * lz;
  pos.z = v.pos.z + fz * lx + fx * lz;
}
