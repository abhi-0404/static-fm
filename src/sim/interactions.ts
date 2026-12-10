/** Dynamic collisions: car against car (impulses and damage) and car against street props (smashing). */
import type { Rng } from '../core/rng';
import { CIRCLE_SLOTS, bodyShape, distToVehicle } from './collision';
import { clamp } from './math';
import { PROP_TRAITS, type PropField } from './props';
import type { Prop, Vehicle } from './types';
import { applyImpactDamage } from './vehicle';

const PAIR_RESTITUTION = 0.35;
/** Above this height cars pass over each other and over props. */
const CLEARANCE = 1.2;

/** Resolve overlap between two vehicles. Returns the closing speed along the contact normal (0 if no collision). */
export function resolveVehiclePair(a: Vehicle, b: Vehicle): number {
  if (a.airY > CLEARANCE || b.airY > CLEARANCE) return 0;
  const reach = (a.model.length + b.model.length) / 2;
  if (Math.abs(a.pos.x - b.pos.x) > reach || Math.abs(a.pos.z - b.pos.z) > reach) return 0;

  const sa = bodyShape(a);
  const sb = bodyShape(b);
  const afx = Math.cos(a.heading);
  const afz = Math.sin(a.heading);
  const bfx = Math.cos(b.heading);
  const bfz = Math.sin(b.heading);
  let bestPen = 0;
  let nx = 0;
  let nz = 0;
  let ax = 0;
  let az = 0;
  for (const ma of CIRCLE_SLOTS) {
    const cax = a.pos.x + afx * sa.offset * ma;
    const caz = a.pos.z + afz * sa.offset * ma;
    for (const mb of CIRCLE_SLOTS) {
      const dx = cax - (b.pos.x + bfx * sb.offset * mb);
      const dz = caz - (b.pos.z + bfz * sb.offset * mb);
      const d = Math.hypot(dx, dz);
      const pen = sa.radius + sb.radius - d;
      if (pen > bestPen) {
        bestPen = pen;
        const inv = d > 1e-6 ? 1 / d : 0;
        nx = d > 1e-6 ? dx * inv : 1;
        nz = d > 1e-6 ? dz * inv : 0;
        ax = cax - nx * sa.radius;
        az = caz - nz * sa.radius;
      }
    }
  }
  if (bestPen <= 0) return 0;

  const ma = a.model.mass;
  const mb = b.model.mass;
  const share = ma + mb;
  const push = bestPen + 0.01;
  a.pos.x += nx * push * (mb / share);
  a.pos.z += nz * push * (mb / share);
  b.pos.x -= nx * push * (ma / share);
  b.pos.z -= nz * push * (ma / share);

  const vn = (a.vel.x - b.vel.x) * nx + (a.vel.z - b.vel.z) * nz;
  if (vn >= 0) return 0;
  const closing = -vn;
  const j = (-(1 + PAIR_RESTITUTION) * vn) / (1 / ma + 1 / mb);
  a.vel.x += (nx * j) / ma;
  a.vel.z += (nz * j) / ma;
  b.vel.x -= (nx * j) / mb;
  b.vel.z -= (nz * j) / mb;
  applyImpactDamage(a, closing, (2 * mb) / share);
  applyImpactDamage(b, closing, (2 * ma) / share);
  const leverA = (ax - a.pos.x) * nz - (az - a.pos.z) * nx;
  const leverB = (ax - b.pos.x) * nz - (az - b.pos.z) * nx;
  a.angVel = clamp(a.angVel + leverA * closing * 0.04 * (mb / share), -4, 4);
  b.angVel = clamp(b.angVel - leverB * closing * 0.04 * (ma / share), -4, 4);
  return closing;
}

/**
 * Smash every intact prop the moving vehicle touches. Props are launched along the car's velocity with a random kick,
 * and the car loses a little speed per prop. Newly smashed props are appended to `out`.
 */
export function smashProps(v: Vehicle, field: PropField, rng: Rng, scratch: number[], out: Prop[]): void {
  const speed = Math.hypot(v.vel.x, v.vel.z);
  if (speed < 2.5 || v.airY > CLEARANCE) return;
  field.nearby(v.pos.x, v.pos.z, v.model.length / 2 + 2, scratch);
  for (const i of scratch) {
    const prop = field.props[i]!;
    if (prop.smashed) continue;
    const traits = PROP_TRAITS[prop.kind];
    if (distToVehicle(v, prop.pos.x, prop.pos.z) > traits.radius) continue;
    field.smash(prop, v.vel.x * 0.9 + rng.range(-3, 3), v.vel.z * 0.9 + rng.range(-3, 3), rng.range(-10, 10));
    v.vel.x *= 1 - traits.drag;
    v.vel.z *= 1 - traits.drag;
    out.push(prop);
  }
}
