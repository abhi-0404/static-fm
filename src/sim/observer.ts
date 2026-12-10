/**
 * Watches the player and turns what happens into GameEvents (the facts the radio narrates):
 * district and landmark visits, speeding, big air, crashes and near misses. Also keeps the run statistics.
 */
import type { CrashTarget } from '../core/events';
import type { SimContext } from './context';
import { DISTRICT_DEFS, zoneAt } from './layout';
import { dist } from './math';
import { streetNameAt } from './nav';
import { isAirborne, speedOf } from './vehicle';
import { SIM_DT, type Vehicle } from './types';

const SPEEDING_SPEED = 38;
const BIG_AIR_TIME = 0.6;
const CRASH_MIN_SPEED = 8;
const NEAR_MISS_MIN_SPEED = 15;
const LANDMARK_COOLDOWN = 120;
const SPEEDING_COOLDOWN = 8;
const NEAR_MISS_COOLDOWN = 2.5;
const CRASH_COOLDOWN = 1.2;
/** Gap between car bodies (metres) that counts as a close shave. */
const NEAR_MISS_GAP = 2;
/** Distance from the player at which a walker counts as nearly hit. */
const NEAR_MISS_PED = 3.2;

export class EventObserver {
  private district = '';
  private airTime = 0;
  private airCar = -1;
  private lastSpeeding = -100;
  private lastNearMiss = -100;
  private readonly lastCrash = new Map<CrashTarget, number>();
  private readonly lastLandmark = new Map<string, number>();
  private lastPos: { x: number; z: number } | null = null;

  constructor(private readonly ctx: SimContext) {}

  /** Run after movement each step. */
  update(): void {
    const { state } = this.ctx;
    if (state.tick % 6 === 1) this.updatePlace();
    this.trackStats();
    const car = this.ctx.playerVehicle();
    if (!car) {
      this.airTime = 0;
      this.airCar = -1;
      return;
    }
    this.trackAir(car);
    this.checkSpeeding(speedOf(car));
    this.checkCrashes(car);
    if (speedOf(car) > NEAR_MISS_MIN_SPEED) this.checkNearMiss(car);
  }

  private updatePlace(): void {
    const { state, events } = this.ctx;
    const p = state.player.pos;
    state.street = streetNameAt(state.world, p);
    const zone = zoneAt(p.x, p.z);
    const name = DISTRICT_DEFS.find((d) => d.id === zone)!.name;
    if (name !== this.district) {
      this.district = name;
      state.district = name;
      events.emit({ type: 'district_entered', t: state.time, district: name });
    }
    for (const lm of state.world.landmarks) {
      if (dist(lm.pos, p) > lm.radius) continue;
      const last = this.lastLandmark.get(lm.id) ?? -Infinity;
      if (state.time - last < LANDMARK_COOLDOWN) continue;
      this.lastLandmark.set(lm.id, state.time);
      events.emit({ type: 'landmark_visited', t: state.time, landmarkId: lm.id, landmarkName: lm.name });
    }
  }

  private trackStats(): void {
    const { state } = this.ctx;
    const p = state.player.pos;
    if (this.lastPos) state.stats.distance += Math.hypot(p.x - this.lastPos.x, p.z - this.lastPos.z);
    this.lastPos = { x: p.x, z: p.z };
    const car = this.ctx.playerVehicle();
    if (car) state.stats.topSpeed = Math.max(state.stats.topSpeed, speedOf(car));
  }

  private trackAir(car: Vehicle): void {
    const { state, events } = this.ctx;
    if (car.id !== this.airCar) {
      this.airCar = car.id;
      this.airTime = 0;
    }
    if (isAirborne(car)) {
      this.airTime += SIM_DT;
      return;
    }
    if (this.airTime > BIG_AIR_TIME) {
      events.emit({ type: 'big_air', t: state.time, airTime: this.airTime, street: state.street });
    }
    state.stats.airTime += this.airTime;
    this.airTime = 0;
  }

  private checkSpeeding(speed: number): void {
    const { state, events } = this.ctx;
    if (speed <= SPEEDING_SPEED || state.time - this.lastSpeeding < SPEEDING_COOLDOWN) return;
    this.lastSpeeding = state.time;
    events.emit({ type: 'speeding', t: state.time, speed, street: state.street });
  }

  private checkCrashes(car: Vehicle): void {
    const { state, events, impacts } = this.ctx;
    for (const imp of impacts) {
      if (imp.vehicle !== car && imp.other !== car) continue;
      if (imp.speed < CRASH_MIN_SPEED) continue;
      const last = this.lastCrash.get(imp.kind) ?? -Infinity;
      if (state.time - last < CRASH_COOLDOWN) continue;
      this.lastCrash.set(imp.kind, state.time);
      state.stats.crashes++;
      events.emit({ type: 'crash', t: state.time, speed: imp.speed, target: imp.kind, street: state.street, district: state.district });
    }
  }

  private checkNearMiss(car: Vehicle): void {
    const { state, events } = this.ctx;
    if (state.time - this.lastNearMiss < NEAR_MISS_COOLDOWN) return;
    const close =
      this.ctx.vehiclesNear(car.pos.x, car.pos.z, 9).some((o) => {
        if (o === car) return false;
        const gap = dist(o.pos, car.pos) - (o.model.width + car.model.width) / 2 - 0.5;
        return gap > 0.05 && gap < NEAR_MISS_GAP && o.airY < 1;
      }) || state.peds.some((p) => dist(p.pos, car.pos) < NEAR_MISS_PED);
    if (!close) return;
    this.lastNearMiss = state.time;
    state.stats.nearMisses++;
    events.emit({ type: 'near_miss', t: state.time, speed: speedOf(car), street: state.street });
  }
}
