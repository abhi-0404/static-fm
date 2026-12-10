import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/sim/sim';
import { distToVehicle } from '../../src/sim/collision';
import { addVehicle, clearVehicles, enterStarterCar, eventsOf, runTicks } from './simHelpers';

describe('player on foot', () => {
  it('walks at 4 m/s and sprints at 7 m/s', () => {
    const sim = createSim(2);
    clearVehicles(sim);
    const start = { ...sim.state.player.pos };
    runTicks(sim, 60, { moveX: 0, moveZ: -1 });
    const walked = Math.hypot(sim.state.player.pos.x - start.x, sim.state.player.pos.z - start.z);
    expect(walked).toBeGreaterThan(2.5);
    expect(walked).toBeLessThan(4.2);
    const mid = { ...sim.state.player.pos };
    runTicks(sim, 60, { moveX: 0, moveZ: -1, sprint: true });
    const sprinted = Math.hypot(sim.state.player.pos.x - mid.x, sim.state.player.pos.z - mid.z);
    expect(sprinted).toBeGreaterThan(5);
    expect(sprinted).toBeLessThan(7.2);
  });

  it('cannot walk through buildings', () => {
    const sim = createSim(2);
    sim.teleport({ x: -100, z: -250 });
    const b = sim.state.world.buildings.find((x) => x.rect.minX > -110 && x.rect.minX < 100 && x.rect.minZ < -240)!;
    sim.teleport({ x: b.rect.minX - 3, z: (b.rect.minZ + b.rect.maxZ) / 2 });
    runTicks(sim, 240, { moveX: 1, moveZ: 0, sprint: true });
    const p = sim.state.player.pos;
    const inside = p.x > b.rect.minX && p.x < b.rect.maxX && p.z > b.rect.minZ && p.z < b.rect.maxZ;
    expect(inside).toBe(false);
  });
});

describe('entering and leaving cars', () => {
  it('enters the starter car (not stolen), drives, and exits next to it', () => {
    const sim = createSim(2);
    const car = enterStarterCar(sim);
    expect(sim.state.player.mode).toBe('vehicle');
    expect(car.role).toBe('player');
    const taken = eventsOf(sim, 'car_taken');
    expect(taken).toHaveLength(1);
    expect(taken[0]!.stolen).toBe(false);
    expect(taken[0]!.model).toBe('Vesta Comet');
    runTicks(sim, 60, { throttle: 1 });
    expect(Math.hypot(car.vel.x, car.vel.z)).toBeGreaterThan(10);
    expect(sim.state.player.pos.x).toBe(car.pos.x);
    runTicks(sim, 240, { brake: 1 });
    runTicks(sim, 1, { interact: true });
    expect(sim.state.player.mode).toBe('foot');
    expect(sim.state.player.vehicleId).toBeNull();
    expect(car.role).toBe('abandoned');
    expect(distToVehicle(car, sim.state.player.pos.x, sim.state.player.pos.z)).toBeLessThan(3.5);
    expect(eventsOf(sim, 'car_exited')).toHaveLength(1);
  });

  it('ignores interact when no car is within 3.5 m', () => {
    const sim = createSim(2);
    clearVehicles(sim);
    runTicks(sim, 3, { interact: true });
    expect(sim.state.player.mode).toBe('foot');
  });

  it('stealing a parked car with a witness adds heat; without one it does not', () => {
    const sim = createSim(4);
    clearVehicles(sim);
    for (const ped of sim.state.peds) ped.pos = { x: 5000, z: 5000 };
    const p = sim.state.player.pos;
    addVehicle(sim, 'canary_cab', { x: p.x + 2.5, z: p.z }, 0, 'parked');
    runTicks(sim, 1);
    const quiet = createSim(4);
    clearVehicles(quiet);
    const carA = addVehicle(quiet, 'canary_cab', { x: p.x + 2.5, z: p.z }, 0, 'parked');
    runTicks(quiet, 1);
    // Force every ped far away just before the interact step (peds are re-placed after the player acts).
    for (const ped of quiet.state.peds) ped.pos = { x: 5000, z: 5000 };
    runTicks(quiet, 1, { interact: true });
    expect(quiet.state.player.vehicleId).toBe(carA.id);
    expect(quiet.state.player.heat).toBe(0);
    expect(eventsOf(quiet, 'car_taken')[0]!.stolen).toBe(true);

    const witnessed = createSim(4);
    clearVehicles(witnessed);
    addVehicle(witnessed, 'canary_cab', { x: p.x + 2.5, z: p.z }, 0, 'parked');
    runTicks(witnessed, 1);
    witnessed.state.peds[0]!.pos = { x: p.x + 5, z: p.z + 5 };
    runTicks(witnessed, 1, { interact: true });
    expect(witnessed.state.player.heat).toBeGreaterThanOrEqual(1);
    expect(eventsOf(witnessed, 'heat_changed')[0]!.reason).toMatch(/stole/);
    expect(eventsOf(witnessed, 'chase_started')).toHaveLength(1);
  });

  it('stealing a police car adds two stars', () => {
    const sim = createSim(4);
    clearVehicles(sim);
    const p = sim.state.player.pos;
    addVehicle(sim, 'wardog_interceptor', { x: p.x + 2.5, z: p.z }, 0, 'police');
    runTicks(sim, 1);
    runTicks(sim, 1, { interact: true });
    expect(sim.state.player.heat).toBeGreaterThanOrEqual(2);
    expect(eventsOf(sim, 'heat_changed')[0]!.to).toBeGreaterThanOrEqual(2);
  });
});
