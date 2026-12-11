import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/sim/sim';
import { RESPRAY_COP_RADIUS, RESPRAY_COST_PER_STAR, RESPRAY_ID, RESPRAY_MAX_SPEED, garagePos, resprayCost, resprayStatus } from '../../src/sim/respray';
import type { SimApi, Vec2 } from '../../src/sim/types';
import { addVehicle, clearVehicles, enterStarterCar, eventsOf, runTicks } from './simHelpers';

/** A sim with the player in the starter car, parked at the garage door on a quiet street. */
function atGarage(): { sim: SimApi; door: Vec2 } {
  const sim = createSim(42);
  const car = enterStarterCar(sim);
  clearVehicles(sim, [car]);
  const door = garagePos(sim.state)!;
  sim.teleport(door);
  car.vel.x = 0;
  car.vel.z = 0;
  return { sim, door };
}

describe('Spritz & Shine Respray', () => {
  it('is a real landmark on a road, and costs 150 per star', () => {
    const sim = createSim(42);
    const lm = sim.state.world.landmarks.find((l) => l.id === RESPRAY_ID)!;
    expect(lm.name).toBe('Spritz & Shine Respray');
    expect(RESPRAY_COST_PER_STAR).toBe(150);
    expect(resprayCost(0)).toBe(0);
    expect(resprayCost(0.2)).toBe(150);
    expect(resprayCost(3)).toBe(450);
    expect(resprayCost(4.01)).toBe(750);
  });

  it('repaints the car, repairs it, clears the heat, ends the chase as escaped and charges 150 per star', () => {
    const { sim } = atGarage();
    const car = sim.state.vehicles.find((v) => v.id === sim.state.player.vehicleId)!;
    const oldColor = car.color;
    car.damage = 0.7;
    sim.setHeat(2);
    sim.state.player.cash = 1000;
    const escapedBefore = sim.state.stats.chasesEscaped;
    runTicks(sim, 3);
    expect(car.color).not.toBe(oldColor);
    expect(car.damage).toBe(0);
    expect(sim.state.player.heat).toBe(0);
    expect(sim.state.player.cash).toBe(700);
    const [ev] = eventsOf(sim, 'respray');
    expect(ev).toMatchObject({ type: 'respray', cost: 300, color: car.color });
    expect(ev!.street.length).toBeGreaterThan(0);
    expect(eventsOf(sim, 'cash_changed').some((e) => e.delta === -300)).toBe(true);
    expect(eventsOf(sim, 'chase_ended').at(-1)).toMatchObject({ outcome: 'escaped' });
    expect(sim.state.stats.chasesEscaped).toBe(escapedBefore + 1);
    // One respray, not one per tick.
    runTicks(sim, 30);
    expect(eventsOf(sim, 'respray')).toHaveLength(1);
  });

  it('does nothing without heat, without enough cash, or when moving fast', () => {
    const noHeat = atGarage();
    runTicks(noHeat.sim, 10);
    expect(eventsOf(noHeat.sim, 'respray')).toHaveLength(0);

    const broke = atGarage();
    broke.sim.setHeat(3);
    broke.sim.state.player.cash = 449;
    runTicks(broke.sim, 5);
    expect(eventsOf(broke.sim, 'respray')).toHaveLength(0);
    expect(resprayStatus(broke.sim.state)).toBe('no_cash');
    expect(broke.sim.state.player.heat).toBeGreaterThan(0);

    const fast = atGarage();
    const car = fast.sim.state.vehicles.find((v) => v.id === fast.sim.state.player.vehicleId)!;
    fast.sim.setHeat(1);
    fast.sim.state.player.cash = 1000;
    car.vel.x = RESPRAY_MAX_SPEED + 3;
    expect(resprayStatus(fast.sim.state)).toBe('too_fast');
    expect(eventsOf(fast.sim, 'respray')).toHaveLength(0);
  });

  it('refuses when a cop is within 25 m ("they saw you go in") and works once the cop is further away', () => {
    const { sim, door } = atGarage();
    sim.setHeat(1);
    sim.state.player.cash = 1000;
    const cop = addVehicle(sim, 'wardog_interceptor', { x: door.x + 3, z: door.z + RESPRAY_COP_RADIUS - 2 }, 0, 'police');
    cop.vel.x = 0;
    cop.vel.z = 0;
    expect(resprayStatus(sim.state)).toBe('cop_near');
    runTicks(sim, 2);
    expect(eventsOf(sim, 'respray')).toHaveLength(0);
    expect(sim.state.player.heat).toBeGreaterThan(0);
    cop.pos.z = door.z + RESPRAY_COP_RADIUS + 5;
    cop.vel.x = 0;
    cop.vel.z = 0;
    expect(resprayStatus(sim.state)).toBe('ready');
    runTicks(sim, 1);
    expect(eventsOf(sim, 'respray')).toHaveLength(1);
  });

  it('never fires on foot or away from the door', () => {
    const sim = createSim(42);
    sim.setHeat(2);
    sim.state.player.cash = 5000;
    runTicks(sim, 5);
    expect(resprayStatus(sim.state)).toBe('away');
    expect(eventsOf(sim, 'respray')).toHaveLength(0);
  });
});
