import { describe, expect, it } from 'vitest';
import { createCollisionContext, isInWater, lineOfSight, moveVehicle, pointInBuilding, resolveFootStatic } from '../../src/sim/collision';
import { resolveVehiclePair } from '../../src/sim/interactions';
import { createSim } from '../../src/sim/sim';
import { SIM_DT, type Vec2 } from '../../src/sim/types';
import { createVehicle, speedOf, stepVehicleDynamics } from '../../src/sim/vehicle';
import { getModel } from '../../src/sim/vehicleModels';
import { generateWorld } from '../../src/sim/world';
import { addVehicle, clearVehicles, enterStarterCar, eventsOf, runTicks } from './simHelpers';

const world = generateWorld(3);
const ctx = createCollisionContext(world);

describe('static collision', () => {
  it('never lets a car at top speed tunnel into a building, from any side', () => {
    const car = getModel('vesta_comet');
    let runs = 0;
    for (const b of world.buildings.filter((_, i) => i % 6 === 0)) {
      const cx = (b.rect.minX + b.rect.maxX) / 2;
      const cz = (b.rect.minZ + b.rect.maxZ) / 2;
      const starts: [Vec2, number][] = [
        [{ x: b.rect.minX - 30, z: cz }, 0],
        [{ x: b.rect.maxX + 30, z: cz }, Math.PI],
        [{ x: cx, z: b.rect.minZ - 30 }, Math.PI / 2],
        [{ x: cx, z: b.rect.maxZ + 30 }, -Math.PI / 2],
      ];
      for (const [pos, heading] of starts) {
        if (pointInBuilding(ctx, pos.x, pos.z) || Math.abs(pos.x) > 340 || Math.abs(pos.z) > 340) continue;
        const v = createVehicle(1, car, '#fff', 'player', pos, heading);
        v.vel.x = Math.cos(heading) * car.maxSpeed;
        v.vel.z = Math.sin(heading) * car.maxSpeed;
        for (let i = 0; i < 240; i++) {
          stepVehicleDynamics(v, { throttle: 1, brake: 0, steer: 0, handbrake: false }, SIM_DT);
          moveVehicle(ctx, v, SIM_DT);
          expect(pointInBuilding(ctx, v.pos.x, v.pos.z)).toBe(false);
          expect(Math.abs(v.pos.x)).toBeLessThanOrEqual(360);
          expect(Math.abs(v.pos.z)).toBeLessThanOrEqual(360);
        }
        runs++;
      }
    }
    expect(runs).toBeGreaterThan(40);
  });

  it('slides along a wall instead of stopping dead', () => {
    const b = world.buildings.find((x) => x.rect.maxX - x.rect.minX > 20 && x.rect.minX > -300)!;
    const v = createVehicle(1, getModel('vesta_comet'), '#fff', 'player', { x: b.rect.minX - 8, z: b.rect.minZ - 6 }, 0.35);
    if (pointInBuilding(ctx, v.pos.x, v.pos.z)) return;
    v.vel.x = Math.cos(0.35) * 30;
    v.vel.z = Math.sin(0.35) * 30;
    let hit = 0;
    for (let i = 0; i < 90; i++) {
      const h = moveVehicle(ctx, v, SIM_DT);
      if (h) hit = Math.max(hit, h.speed);
    }
    expect(speedOf(v)).toBeGreaterThan(10);
    expect(hit).toBeGreaterThan(0);
  });

  it('keeps walkers out of buildings and water', () => {
    const b = world.buildings[10]!;
    const p = { x: b.rect.minX - 2, z: (b.rect.minZ + b.rect.maxZ) / 2 };
    for (let i = 0; i < 200; i++) {
      p.x += 0.2;
      resolveFootStatic(ctx, p, 0.4);
      expect(pointInBuilding(ctx, p.x, p.z)).toBe(false);
    }
    const sea = { x: 200, z: 300 };
    resolveFootStatic(ctx, sea, 0.4);
    expect(isInWater(world, sea.x, sea.z)).toBe(false);
  });

  it('line of sight is blocked by buildings', () => {
    const b = world.buildings[5]!;
    const cz = (b.rect.minZ + b.rect.maxZ) / 2;
    expect(lineOfSight(ctx, b.rect.minX - 10, cz, b.rect.maxX + 10, cz)).toBe(false);
    expect(lineOfSight(ctx, b.rect.minX - 10, b.rect.minZ - 10, b.rect.minX - 10, b.rect.minZ - 30)).toBe(true);
  });
});

describe('vehicle collisions', () => {
  it('a head-on crash exchanges momentum, damages both cars and separates them', () => {
    const a = createVehicle(1, getModel('marlow_burgher'), '#fff', 'player', { x: 0, z: 0 }, 0);
    const b = createVehicle(2, getModel('canary_cab'), '#fff', 'traffic', { x: 3.6, z: 0 }, Math.PI);
    a.vel.x = 20;
    b.vel.x = -20;
    const closing = resolveVehiclePair(a, b);
    expect(closing).toBeGreaterThan(15);
    expect(a.damage).toBeGreaterThan(0.1);
    expect(b.damage).toBeGreaterThan(0.1);
    expect(a.vel.x).toBeLessThan(5);
    expect(b.vel.x).toBeGreaterThan(-5);
    expect(Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z)).toBeGreaterThan(3.9);
  });

  it('a heavy van hurts a compact more than the compact hurts it', () => {
    const van = createVehicle(1, getModel('dozer_haulabout'), '#fff', 'traffic', { x: 0, z: 0 }, 0);
    const pip = createVehicle(2, getModel('pebble_pip'), '#fff', 'traffic', { x: 4, z: 0 }, Math.PI);
    van.vel.x = 15;
    pip.vel.x = -15;
    resolveVehiclePair(van, pip);
    expect(pip.damage).toBeGreaterThan(van.damage);
  });
});

describe('in the sim', () => {
  it('smashes props, reports prop_smashed and flings the prop', () => {
    const sim = createSim(11);
    const car = enterStarterCar(sim);
    clearVehicles(sim, [car]);
    const simCtx = createCollisionContext(sim.state.world);
    const prop = sim.state.props.find((p) => {
      const clear = [-14, -8, -2, 2].every((dx) => !pointInBuilding(simCtx, p.pos.x + dx, p.pos.z));
      return clear && Math.abs(p.pos.x) < 300;
    })!;
    const original = { ...prop.pos };
    car.pos = { x: prop.pos.x - 14, z: prop.pos.z };
    car.heading = 0;
    car.vel = { x: 14, z: 0 };
    runTicks(sim, 90, { throttle: 0.4 });
    expect(prop.smashed).toBe(true);
    const evt = eventsOf(sim, 'prop_smashed');
    expect(evt.some((e) => e.prop === prop.kind)).toBe(true);
    expect(sim.state.stats.propsSmashed).toBeGreaterThan(0);
    expect(Math.hypot(prop.pos.x - original.x, prop.pos.z - original.z)).toBeGreaterThan(0.5);
  });

  it('puts a car that drives into the sea back on a road', () => {
    const sim = createSim(5);
    const car = enterStarterCar(sim);
    sim.teleport({ x: 200, z: 300 });
    expect(isInWater(sim.state.world, car.pos.x, car.pos.z)).toBe(true);
    runTicks(sim, 2);
    expect(isInWater(sim.state.world, car.pos.x, car.pos.z)).toBe(false);
    expect(Number.isFinite(car.pos.x)).toBe(true);
  });

  it('keeps a stationary parked car where it is when nothing touches it', () => {
    const sim = createSim(5);
    const parked = addVehicle(sim, 'pebble_pip', { x: 0, z: -100 }, 0, 'parked');
    const before = { ...parked.pos };
    runTicks(sim, 120);
    expect(parked.pos).toEqual(before);
  });
});
