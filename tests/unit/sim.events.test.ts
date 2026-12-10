import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/sim/sim';
import { addVehicle, clearVehicles, enterStarterCar, eventsOf, runTicks } from './simHelpers';

describe('event emission', () => {
  it('reports the starting district and landmark, then district changes', () => {
    const sim = createSim(3);
    runTicks(sim, 10);
    expect(eventsOf(sim, 'district_entered')[0]!.district).toBe('Gleam Central');
    expect(eventsOf(sim, 'landmark_visited')[0]!.landmarkId).toBe('radio_tower');
    sim.teleport({ x: 300, z: 100 });
    runTicks(sim, 10);
    expect(eventsOf(sim, 'district_entered').map((e) => e.district)).toEqual(['Gleam Central', 'Rustwater Docks']);
    expect(sim.state.district).toBe('Rustwater Docks');
    expect(sim.state.street).not.toBe('');
  });

  it('landmark visits respect a cooldown', () => {
    const sim = createSim(3);
    for (let i = 0; i < 3; i++) {
      sim.teleport({ x: 45, z: 285 });
      runTicks(sim, 12);
      sim.teleport({ x: 0, z: -100 });
      runTicks(sim, 12);
    }
    expect(eventsOf(sim, 'landmark_visited').filter((e) => e.landmarkId === 'pier')).toHaveLength(1);
  });

  it('emits speeding above 38 m/s, with a cooldown', () => {
    const sim = createSim(3);
    const car = enterStarterCar(sim);
    clearVehicles(sim, [car]);
    sim.teleport({ x: -315, z: -135 });
    car.heading = 0;
    car.vel = { x: 45, z: 0 };
    runTicks(sim, 30, { throttle: 1 });
    expect(eventsOf(sim, 'speeding')).toHaveLength(1);
    expect(eventsOf(sim, 'speeding')[0]!.speed).toBeGreaterThan(38);
  });

  it('emits crash when the player hits a building at speed, once per cooldown', () => {
    const sim = createSim(3);
    const car = enterStarterCar(sim);
    clearVehicles(sim, [car]);
    const b = sim.state.world.buildings.find((x) => x.rect.minX > -100 && x.rect.minX < 100 && x.rect.minZ > -200 && x.rect.minZ < 0)!;
    const cz = (b.rect.minZ + b.rect.maxZ) / 2;
    sim.teleport({ x: b.rect.minX - 20, z: cz });
    car.heading = 0;
    car.vel = { x: 25, z: 0 };
    runTicks(sim, 60, { throttle: 1 });
    const crashes = eventsOf(sim, 'crash');
    expect(crashes.length).toBeGreaterThanOrEqual(1);
    expect(crashes[0]).toMatchObject({ target: 'building' });
    expect(crashes[0]!.speed).toBeGreaterThan(8);
    expect(car.damage).toBeGreaterThan(0.1);
    expect(sim.state.stats.crashes).toBeGreaterThanOrEqual(1);
  });

  it('emits big_air after a ramp jump', () => {
    const sim = createSim(3);
    const car = enterStarterCar(sim);
    clearVehicles(sim, [car]);
    const ramp = sim.state.world.ramps[0]!;
    const back = 30;
    sim.teleport({ x: ramp.pos.x - Math.cos(ramp.heading) * back, z: ramp.pos.z - Math.sin(ramp.heading) * back });
    car.heading = ramp.heading;
    car.vel = { x: Math.cos(ramp.heading) * 26, z: Math.sin(ramp.heading) * 26 };
    runTicks(sim, 150, { throttle: 1 });
    const air = eventsOf(sim, 'big_air');
    expect(air.length).toBeGreaterThanOrEqual(1);
    expect(air[0]!.airTime).toBeGreaterThan(0.6);
  });

  it('emits near_miss when passing close to another car at speed', () => {
    const sim = createSim(3);
    const car = enterStarterCar(sim);
    clearVehicles(sim, [car]);
    sim.teleport({ x: -315, z: -135 });
    car.heading = 0;
    car.vel = { x: 22, z: 0 };
    addVehicle(sim, 'canary_cab', { x: -250, z: -135 + 3.4 }, 0, 'parked');
    runTicks(sim, 150, { throttle: 0.6 });
    expect(eventsOf(sim, 'near_miss').length).toBeGreaterThanOrEqual(1);
  });

  it('every event is well formed with finite timestamps', () => {
    const sim = createSim(3);
    enterStarterCar(sim);
    runTicks(sim, 300, { throttle: 1, steer: 0.2 });
    for (const e of sim.events.history) {
      expect(Number.isFinite(e.t)).toBe(true);
      expect(typeof e.type).toBe('string');
    }
  });
});
