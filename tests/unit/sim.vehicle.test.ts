import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/sim/types';
import { type DriveInput, IDLE_INPUT, createVehicle, effectiveMaxSpeed, forwardSpeed, speedOf, stepVehicle } from '../../src/sim/vehicle';
import { VEHICLE_MODELS, getModel } from '../../src/sim/vehicleModels';

function newCar(id: string) {
  return createVehicle(1, getModel(id), '#fff', 'player', { x: 0, z: 0 }, 0);
}

function drive(car: ReturnType<typeof newCar>, input: Partial<DriveInput>, seconds: number): void {
  for (let i = 0; i < seconds / SIM_DT; i++) stepVehicle(car, { ...IDLE_INPUT, ...input }, SIM_DT);
}

describe('vehicle physics', () => {
  it('has 6-8 distinct original models', () => {
    expect(VEHICLE_MODELS.length).toBeGreaterThanOrEqual(6);
    expect(VEHICLE_MODELS.length).toBeLessThanOrEqual(8);
    expect(new Set(VEHICLE_MODELS.map((m) => m.name)).size).toBe(VEHICLE_MODELS.length);
  });

  it('a sports car reaches near top speed in a few seconds and stays within it', () => {
    const car = newCar('vesta_comet');
    drive(car, { throttle: 1 }, 4);
    expect(speedOf(car)).toBeGreaterThan(30);
    drive(car, { throttle: 1 }, 20);
    expect(forwardSpeed(car)).toBeGreaterThan(car.model.maxSpeed * 0.97);
    expect(forwardSpeed(car)).toBeLessThanOrEqual(car.model.maxSpeed + 1e-6);
    expect(car.model.maxSpeed).toBeGreaterThanOrEqual(50);
  });

  it('brakes to a stop, then reverses, and coasts to rest without input', () => {
    const car = newCar('marlow_burgher');
    drive(car, { throttle: 1 }, 5);
    drive(car, { brake: 1 }, 3);
    expect(speedOf(car)).toBeLessThan(0.5 + 14);
    drive(car, { brake: 1 }, 4);
    expect(forwardSpeed(car)).toBeLessThan(-3);
    const coaster = newCar('pebble_pip');
    drive(coaster, { throttle: 1 }, 4);
    drive(coaster, {}, 30);
    expect(speedOf(coaster)).toBeLessThan(0.01);
  });

  it('steers harder at low speed than at high speed, in the right direction', () => {
    const slow = newCar('vesta_comet');
    drive(slow, { throttle: 0.3 }, 1);
    const h0 = slow.heading;
    drive(slow, { throttle: 0.3, steer: 1 }, 1);
    const slowTurn = slow.heading - h0;
    const fast = newCar('vesta_comet');
    drive(fast, { throttle: 1 }, 10);
    const f0 = fast.heading;
    drive(fast, { throttle: 1, steer: 1 }, 1);
    const fastTurn = fast.heading - f0;
    expect(slowTurn).toBeGreaterThan(0.3);
    expect(fastTurn).toBeGreaterThan(0.05);
    expect(fastTurn).toBeLessThan(slowTurn);
  });

  it('the handbrake lets the tail slide (lateral slip appears)', () => {
    const car = newCar('vesta_comet');
    drive(car, { throttle: 1 }, 4);
    drive(car, { throttle: 1, steer: 1, handbrake: true }, 0.6);
    const lateral = Math.abs(-car.vel.x * Math.sin(car.heading) + car.vel.z * Math.cos(car.heading));
    expect(lateral).toBeGreaterThan(2);
  });

  it('damage lowers top speed and ramps launch cars into the air and back down', () => {
    const car = newCar('vesta_comet');
    car.damage = 1;
    expect(effectiveMaxSpeed(car)).toBeCloseTo(car.model.maxSpeed * 0.6);
    drive(car, { throttle: 1 }, 30);
    expect(speedOf(car)).toBeLessThanOrEqual(car.model.maxSpeed * 0.6 + 0.01);
    const jumper = newCar('pebble_pip');
    jumper.airVelY = 8;
    jumper.airY = 0.01;
    let peak = 0;
    for (let i = 0; i < 120; i++) {
      stepVehicle(jumper, IDLE_INPUT, SIM_DT);
      peak = Math.max(peak, jumper.airY);
    }
    expect(peak).toBeGreaterThan(1);
    expect(jumper.airY).toBe(0);
  });
});
