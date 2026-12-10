import { describe, expect, it } from 'vitest';
import { generateProps } from '../../src/sim/props';
import { findRoute, snapToRoad } from '../../src/sim/nav';
import { pointInRect, rectCenter } from '../../src/sim/math';
import { generateWorld } from '../../src/sim/world';
import type { Rect, WorldMap } from '../../src/sim/types';

const world = generateWorld(7);

function roadRect(r: WorldMap['roads'][number]): Rect {
  const hw = r.width / 2;
  return {
    minX: Math.min(r.a.x, r.b.x) - hw,
    maxX: Math.max(r.a.x, r.b.x) + hw,
    minZ: Math.min(r.a.z, r.b.z) - hw,
    maxZ: Math.max(r.a.z, r.b.z) + hw,
  };
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
}

describe('generateWorld', () => {
  it('is identical for the same seed and different for another', () => {
    expect(JSON.stringify(generateWorld(7))).toBe(JSON.stringify(world));
    expect(JSON.stringify(generateWorld(8))).not.toBe(JSON.stringify(world));
  });

  it('has the required scale and content', () => {
    expect(world.bounds.maxX - world.bounds.minX).toBe(720);
    expect(world.districts).toHaveLength(5);
    expect(world.landmarks.length).toBeGreaterThanOrEqual(12);
    expect(world.ramps.length).toBeGreaterThanOrEqual(6);
    expect(world.ramps.length).toBeLessThanOrEqual(10);
    expect(world.parks?.length).toBeGreaterThan(0);
    expect(world.buildings.length).toBeGreaterThan(150);
    expect(new Set(world.roads.map((r) => r.name)).size).toBe(world.roads.length);
    expect(new Set(world.landmarks.map((l) => l.id)).size).toBe(world.landmarks.length);
    for (const id of ['radio_tower', 'pier', 'lighthouse', 'police_hq', 'burger_shack', 'casino_boat']) {
      expect(world.landmarks.some((l) => l.id === id)).toBe(true);
    }
  });

  it('keeps buildings off the roads and inside the world', () => {
    const roads = world.roads.map(roadRect);
    for (const b of world.buildings) {
      expect(b.rect.minX).toBeGreaterThanOrEqual(world.bounds.minX);
      expect(b.rect.maxX).toBeLessThanOrEqual(world.bounds.maxX);
      expect(roads.some((r) => overlaps(r, b.rect))).toBe(false);
      expect(world.water.some((w) => overlaps(w, b.rect))).toBe(false);
    }
  });

  it('places every landmark on a road and routes to each from police HQ', () => {
    const hq = world.landmarks.find((l) => l.id === 'police_hq')!;
    for (const lm of world.landmarks) {
      const hit = snapToRoad(world, lm.pos);
      expect(hit.dist, lm.id).toBeLessThanOrEqual(hit.road.width / 2);
      const route = findRoute(world, hq.pos, lm.pos);
      expect(route.length, lm.id).toBeGreaterThan(0);
      const end = route[route.length - 1]!;
      expect(Math.hypot(end.x - lm.pos.x, end.z - lm.pos.z), lm.id).toBeLessThan(1);
    }
  });

  it('has ramps on roads and landmarks outside the water', () => {
    for (const r of world.ramps) expect(snapToRoad(world, r.pos).dist).toBeLessThan(0.5);
    for (const lm of world.landmarks) expect(world.water.some((w) => pointInRect(w, lm.pos.x, lm.pos.z))).toBe(false);
  });

  it('puts the water on the south edge with the pier crossing it', () => {
    const pier = world.roads.find((r) => r.name === 'Halcyon Pier')!;
    const tip = pier.b;
    expect(world.water.some((w) => pointInRect(w, tip.x - 20, tip.z - 20))).toBe(true);
    expect(world.water.some((w) => pointInRect(w, tip.x, tip.z - 20))).toBe(false);
    expect(rectCenter(world.water[0]!).z).toBeGreaterThan(280);
  });
});

describe('generateProps', () => {
  it('creates about 300 props, deterministically, outside buildings', () => {
    const props = generateProps(world);
    expect(props.length).toBeGreaterThanOrEqual(280);
    expect(JSON.stringify(generateProps(world))).toBe(JSON.stringify(props));
    for (const p of props) {
      expect(world.buildings.some((b) => pointInRect(b.rect, p.pos.x, p.pos.z))).toBe(false);
    }
  });
});
