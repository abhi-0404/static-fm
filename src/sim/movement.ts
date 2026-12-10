/** The movement phase of a step: integrate vehicles with collisions, ramps, water, vehicle pairs and props. */
import { isInWater, moveVehicle } from './collision';
import type { SimContext } from './context';
import { resolveVehiclePair, smashProps } from './interactions';
import { snapToRoad } from './nav';
import type { Prop, Vehicle } from './types';
import { RAMP_MIN_SPEED, applyImpactDamage, forwardSpeed, isAirborne, launchVehicle, speedOf } from './vehicle';

/** Closing speeds below this are brushes, not crashes. */
const MIN_IMPACT = 1;

export class MovementSystem {
  private readonly smashed: Prop[] = [];
  private readonly scratch: number[] = [];

  /** `onPropSmashed` is told about every prop a vehicle knocks over. */
  constructor(
    private readonly ctx: SimContext,
    private readonly onPropSmashed: (prop: Prop, by: Vehicle) => void,
  ) {}

  step(dt: number): void {
    const { state, impacts } = this.ctx;
    impacts.length = 0;
    for (const v of state.vehicles) {
      if (!isIdle(v)) this.moveOne(v, dt);
    }
    this.ctx.reindex();
    this.collidePairs();
    this.smashAll();
    this.ctx.props.update(dt);
  }

  private moveOne(v: Vehicle, dt: number): void {
    const hit = moveVehicle(this.ctx.collision, v, dt);
    if (hit && hit.speed > MIN_IMPACT) {
      applyImpactDamage(v, hit.speed);
      this.ctx.impacts.push({ vehicle: v, other: null, kind: hit.kind, speed: hit.speed });
    }
    this.checkRamps(v);
    if (isInWater(this.ctx.state.world, v.pos.x, v.pos.z)) this.rescueFromWater(v);
  }

  private checkRamps(v: Vehicle): void {
    if (isAirborne(v)) return;
    const vf = forwardSpeed(v);
    if (vf < RAMP_MIN_SPEED) return;
    for (const r of this.ctx.state.world.ramps) {
      const dx = v.pos.x - r.pos.x;
      const dz = v.pos.z - r.pos.z;
      const along = dx * Math.cos(r.heading) + dz * Math.sin(r.heading);
      const across = -dx * Math.sin(r.heading) + dz * Math.cos(r.heading);
      if (Math.abs(along) > r.length / 2 || Math.abs(across) > r.width / 2) continue;
      if (Math.cos(v.heading - r.heading) < 0.5) continue;
      launchVehicle(v, vf);
      return;
    }
  }

  /** A car in the sea is put back on the nearest road, standing still. Nobody gets soft-locked in the water. */
  private rescueFromWater(v: Vehicle): void {
    const hit = snapToRoad(this.ctx.state.world, v.pos);
    v.pos.x = hit.point.x;
    v.pos.z = hit.point.z;
    const roadHeading = hit.road.axis === 'x' ? 0 : Math.PI / 2;
    v.heading = Math.cos(v.heading - roadHeading) >= 0 ? roadHeading : roadHeading + Math.PI;
    v.vel.x = 0;
    v.vel.z = 0;
    v.angVel = 0;
    v.airY = 0;
    v.airVelY = 0;
    applyImpactDamage(v, 6);
  }

  private collidePairs(): void {
    const { state, impacts } = this.ctx;
    for (const a of state.vehicles) {
      if (isIdle(a)) continue;
      for (const b of this.ctx.vehiclesNear(a.pos.x, a.pos.z, 7)) {
        if (b === a || (!isIdle(b) && b.id < a.id)) continue;
        const closing = resolveVehiclePair(a, b);
        if (closing > MIN_IMPACT) impacts.push({ vehicle: a, other: b, kind: b.role === 'police' || a.role === 'police' ? 'cop' : 'car', speed: closing });
      }
    }
  }

  /** Only the player and chasing police knock props over; lane-following traffic never leaves the road. */
  private smashAll(): void {
    for (const v of this.ctx.state.vehicles) {
      if ((v.role !== 'player' && v.role !== 'police') || speedOf(v) < 2.5) continue;
      this.smashed.length = 0;
      smashProps(v, this.ctx.props, this.ctx.rng, this.scratch, this.smashed);
      for (const p of this.smashed) this.onPropSmashed(p, v);
    }
  }
}

/** Parked or abandoned cars at rest take no part in the movement phase. */
function isIdle(v: Vehicle): boolean {
  return (v.role === 'parked' || v.role === 'abandoned') && speedOf(v) < 0.05 && !isAirborne(v);
}
