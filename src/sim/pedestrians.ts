/**
 * Pedestrians stroll around the sidewalk loop of a city block. When a fast car heads their way they dive aside
 * (cosmetic only: pedestrians are never hurt) and drift back to their route afterwards.
 */
import type { SimContext } from './context';
import { pointInBuilding } from './collision';
import { computeBlocks } from './layout';
import { clamp, insetRect } from './math';
import type { Pedestrian, Rect, Vec2, Vehicle } from './types';

const PED_COLORS = ['#ff6b6b', '#4ecdc4', '#ffe66d', '#a29bfe', '#fd9644', '#26de81', '#fc5c9c', '#74b9ff'];
/** The walking line runs this far inside the block edge (the middle of the 4 m sidewalk). */
const WALK_INSET = 2;
const DIVE_SPEED = 4.5;
const MAX_OFFSET = 2.4;

interface PedBrain {
  loop: Rect;
  perimeter: number;
  /** Distance travelled along the loop. */
  u: number;
  dir: 1 | -1;
  walkSpeed: number;
  /** Dive displacement from the walking line, and the dive direction while panicking. */
  offX: number;
  offZ: number;
  diveX: number;
  diveZ: number;
}

export class PedestrianSystem {
  private readonly brains: PedBrain[] = [];
  /** Vehicles fast enough to scare pedestrians this step. */
  private readonly fast: Vehicle[] = [];
  private readonly spot: Vec2 = { x: 0, z: 0 };

  constructor(private readonly ctx: SimContext) {}

  /** Place `count` pedestrians on random block sidewalks. */
  populate(count: number): void {
    const { rng, state } = this.ctx;
    const blocks = computeBlocks().filter((b) => b.interior);
    for (let i = 0; i < count; i++) {
      const loop = insetRect(rng.pick(blocks).rect, WALK_INSET);
      const perimeter = 2 * (loop.maxX - loop.minX + (loop.maxZ - loop.minZ));
      const brain: PedBrain = {
        loop,
        perimeter,
        u: rng.range(0, perimeter),
        dir: rng.chance(0.5) ? 1 : -1,
        walkSpeed: rng.range(1.1, 1.7),
        offX: 0,
        offZ: 0,
        diveX: 0,
        diveZ: 0,
      };
      this.brains.push(brain);
      const pos = pointOnLoop(loop, brain.u, this.spot);
      state.peds.push({ id: this.ctx.nextId(), pos: { x: pos.x, z: pos.z }, heading: 0, speed: brain.walkSpeed, color: rng.pick(PED_COLORS), panic: 0 });
    }
  }

  update(dt: number): void {
    const { peds, vehicles, tick } = this.ctx.state;
    this.fast.length = 0;
    for (const v of vehicles) if (v.vel.x * v.vel.x + v.vel.z * v.vel.z > 25) this.fast.push(v);
    for (let i = 0; i < peds.length; i++) this.step(peds[i]!, this.brains[i]!, dt, this.fast.length > 0 && (tick + i) % 3 === 0);
  }

  private step(ped: Pedestrian, brain: PedBrain, dt: number, lookAround: boolean): void {
    if (lookAround && ped.panic <= 0.25) this.checkThreat(ped, brain);
    if (ped.panic > 0) {
      ped.panic = Math.max(0, ped.panic - dt / 1.1);
      brain.offX = clamp(brain.offX + brain.diveX * DIVE_SPEED * dt, -MAX_OFFSET, MAX_OFFSET);
      brain.offZ = clamp(brain.offZ + brain.diveZ * DIVE_SPEED * dt, -MAX_OFFSET, MAX_OFFSET);
    } else {
      const k = Math.exp(-2 * dt);
      brain.offX *= k;
      brain.offZ *= k;
    }
    brain.u = (brain.u + brain.dir * brain.walkSpeed * dt + brain.perimeter) % brain.perimeter;
    const base = pointOnLoop(brain.loop, brain.u, this.spot);
    let x = base.x + brain.offX;
    let z = base.z + brain.offZ;
    if (ped.panic > 0 && pointInBuilding(this.ctx.collision, x, z)) {
      brain.offX = 0;
      brain.offZ = 0;
      x = base.x;
      z = base.z;
    }
    ped.pos.x = x;
    ped.pos.z = z;
    if (ped.panic > 0) {
      ped.speed = DIVE_SPEED;
      ped.heading = Math.atan2(brain.diveZ, brain.diveX);
    } else {
      ped.speed = brain.walkSpeed;
      ped.heading = loopHeading(brain.loop, brain.u, brain.dir);
    }
  }

  /** Dive away from a fast car that is coming toward this pedestrian. */
  private checkThreat(ped: Pedestrian, brain: PedBrain): void {
    for (const car of this.fast) {
      if (Math.abs(car.pos.x - ped.pos.x) > 12 || Math.abs(car.pos.z - ped.pos.z) > 12) continue;
      const speed = Math.hypot(car.vel.x, car.vel.z);
      const fx = car.vel.x / speed;
      const fz = car.vel.z / speed;
      const dx = ped.pos.x - car.pos.x;
      const dz = ped.pos.z - car.pos.z;
      const along = dx * fx + dz * fz;
      const lateral = -dx * fz + dz * fx;
      if (along < -2 || along > speed * 0.9 + 4 || Math.abs(lateral) > 9) continue;
      const side = lateral >= 0 ? 1 : -1;
      ped.panic = 1;
      brain.diveX = -fz * side;
      brain.diveZ = fx * side;
      return;
    }
  }
}

/** Point at distance `u` along the rectangle's perimeter (clockwise from the north-west corner), written into `out`. */
function pointOnLoop(r: Rect, u: number, out: Vec2): Vec2 {
  const w = r.maxX - r.minX;
  const h = r.maxZ - r.minZ;
  if (u < w) {
    out.x = r.minX + u;
    out.z = r.minZ;
  } else if (u < w + h) {
    out.x = r.maxX;
    out.z = r.minZ + (u - w);
  } else if (u < 2 * w + h) {
    out.x = r.maxX - (u - w - h);
    out.z = r.maxZ;
  } else {
    out.x = r.minX;
    out.z = r.maxZ - (u - 2 * w - h);
  }
  return out;
}

function loopHeading(r: Rect, u: number, dir: 1 | -1): number {
  const w = r.maxX - r.minX;
  const h = r.maxZ - r.minZ;
  const base = u < w ? 0 : u < w + h ? Math.PI / 2 : u < 2 * w + h ? Math.PI : -Math.PI / 2;
  return dir === 1 ? base : base + Math.PI;
}
