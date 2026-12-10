import { describe, expect, it } from 'vitest';
import { HeatTracker } from '../../src/sim/heat';
import { EventBus } from '../../src/core/events';
import { createSim } from '../../src/sim/sim';
import { addVehicle, clearVehicles, enterStarterCar, eventsOf, runTicks } from './simHelpers';

function fakeTracker() {
  const events = new EventBus();
  const state = { time: 5, street: 'Test Street', player: { heat: 0, unseenFor: 0 }, stats: { chasesEscaped: 0, busts: 0 } };
  const heat = new HeatTracker({ state: state as never, events, streetAt: () => 'Test Street' });
  return { events, state, heat };
}

describe('HeatTracker', () => {
  it('reports stars, emits heat_changed with a reason, and starts a chase at the first star', () => {
    const { events, state, heat } = fakeTracker();
    heat.add(0.4, 'smashed a hydrant');
    expect(heat.stars).toBe(1);
    heat.add(0.3, 'still smashing');
    expect(events.history.filter((e) => e.type === 'heat_changed')).toHaveLength(1);
    heat.add(1, 'rammed a cop');
    expect(state.player.heat).toBeCloseTo(1.7);
    const types = events.history.map((e) => e.type);
    expect(types).toEqual(['heat_changed', 'chase_started', 'heat_changed']);
    expect(events.history[0]).toMatchObject({ from: 0, to: 1, reason: 'smashed a hydrant' });
  });

  it('caps at five stars and decays to zero, ending the chase as escaped', () => {
    const { events, state, heat } = fakeTracker();
    heat.add(99, 'mayhem');
    expect(state.player.heat).toBe(5);
    state.time = 65;
    let guard = 0;
    while (state.player.heat > 0 && guard++ < 1000) heat.cool(0.35 / 60);
    expect(state.player.heat).toBe(0);
    const end = events.history.find((e) => e.type === 'chase_ended');
    expect(end).toMatchObject({ outcome: 'escaped', duration: 60 });
    expect(state.stats.chasesEscaped).toBe(1);
  });
});

describe('police in the sim', () => {
  it('ramming a police car raises heat', () => {
    const sim = createSim(6);
    const car = enterStarterCar(sim);
    clearVehicles(sim, [car]);
    car.vel = { x: 0, z: 15 };
    car.heading = Math.PI / 2;
    addVehicle(sim, 'wardog_interceptor', { x: car.pos.x, z: car.pos.z + 3.6 }, Math.PI / 2, 'police');
    runTicks(sim, 5);
    expect(sim.state.player.heat).toBeGreaterThan(0);
    expect(eventsOf(sim, 'heat_changed').some((e) => /rammed/.test(e.reason))).toBe(true);
    expect(eventsOf(sim, 'crash').some((e) => e.target === 'cop')).toBe(true);
  });

  it('spawns more police as heat rises, off screen', () => {
    const sim = createSim(6);
    sim.setHeat(4);
    runTicks(sim, 60 * 12);
    const cops = sim.state.vehicles.filter((v) => v.role === 'police');
    expect(cops.length).toBeGreaterThanOrEqual(6);
    expect(cops.length).toBeLessThanOrEqual(10);
    expect(cops.some((c) => c.sirenOn)).toBe(true);
  });

  it('busts a stopped player: 10% fine, heat cleared, respawn at police HQ, chase_ended busted', () => {
    const sim = createSim(6);
    const car = enterStarterCar(sim);
    clearVehicles(sim, [car]);
    sim.setHeat(1);
    addVehicle(sim, 'wardog_interceptor', { x: car.pos.x, z: car.pos.z + 20 }, 0, 'police');
    const cashBefore = sim.state.player.cash;
    let bustedAt = -1;
    for (let i = 0; i < 60 * 20 && bustedAt < 0; i++) {
      runTicks(sim, 1, { handbrake: true });
      if (sim.state.player.busted) bustedAt = i;
    }
    expect(bustedAt).toBeGreaterThan(60 * 2.5);
    expect(sim.state.player.heat).toBe(0);
    expect(sim.state.player.cash).toBe(cashBefore - Math.floor(cashBefore * 0.1));
    expect(sim.state.player.mode).toBe('foot');
    const hq = sim.state.world.landmarks.find((l) => l.id === 'police_hq')!;
    expect(Math.hypot(sim.state.player.pos.x - hq.pos.x, sim.state.player.pos.z - hq.pos.z)).toBeLessThan(15);
    expect(eventsOf(sim, 'chase_ended').map((e) => e.outcome)).toEqual(['busted']);
    expect(sim.state.stats.busts).toBe(1);
    runTicks(sim, 60 * 4);
    expect(sim.state.player.busted).toBe(false);
  });

  it('heat decays and the chase ends as escaped when no cop can see the player', () => {
    const sim = createSim(8);
    sim.teleport({ x: -300, z: -300 });
    sim.setHeat(1);
    for (let i = 0; i < 60 * 40 && sim.state.player.heat > 0; i++) {
      runTicks(sim, 1);
      sim.state.vehicles = sim.state.vehicles.filter((v) => v.role !== 'police');
    }
    expect(sim.state.player.heat).toBe(0);
    expect(eventsOf(sim, 'chase_ended').map((e) => e.outcome)).toEqual(['escaped']);
    expect(sim.state.stats.chasesEscaped).toBe(1);
  });
});
