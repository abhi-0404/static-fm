import { describe, expect, it } from 'vitest';
import { CameraRig } from '../../src/render/camera';
import { OcclusionGrid } from '../../src/render/occlusion';
import { createSim } from '../../src/sim/sim';
import type { Building, Prop } from '../../src/sim/types';

const bounds = { minX: -200, minZ: -200, maxX: 200, maxZ: 200 };
const wall: Building = { id: 1, rect: { minX: -30, maxX: -10, minZ: -5, maxZ: 5 }, height: 20, color: '#888888', zone: 'downtown' };

describe('camera occlusion grid', () => {
  const grid = new OcclusionGrid(bounds, [wall]);

  it('reports the entry point of a segment that crosses a building', () => {
    // From x = 0 towards x = -40 at eye height: the wall face (x = -10, padded to -9.5) is 9.5 m of 40 m away.
    const t = grid.firstHit(0, 2, 0, -40, 2, 0, 0.5);
    expect(t).not.toBeNull();
    expect(t!).toBeCloseTo(9.5 / 40, 3);
  });

  it('is clear when the segment passes over a low building or beside it', () => {
    const low = new OcclusionGrid(bounds, [{ ...wall, height: 3 }]);
    expect(low.firstHit(0, 8, 0, -40, 8, 0, 0.5)).toBeNull();
    expect(grid.firstHit(0, 2, 20, -40, 2, 20, 0.5)).toBeNull();
  });

  it('does not pin the camera when the car hugs a wall and drives away from it', () => {
    // Start 0.3 m from the wall face (inside the 0.7 m padding) and look away from the wall.
    expect(grid.firstHit(-9.7, 2, 0, 20, 2, 0, 0.7)).toBeNull();
    // Looking into the wall still hits it, almost immediately.
    expect(grid.firstHit(-9.7, 2, 0, -40, 2, 0, 0.7)!).toBeLessThan(0.05);
  });

  it('blocks on lamp poles until they are smashed', () => {
    const pole: Prop = { id: 1, kind: 'lamp', pos: { x: 50, z: 50 }, smashed: false, vel: { x: 0, z: 0 }, spin: 0 };
    const g = new OcclusionGrid(bounds, []);
    g.addProps([pole, { ...pole, id: 2, kind: 'cone', pos: { x: 60, z: 50 } }]);
    expect(g.boxCount).toBe(1);
    expect(g.firstHit(40, 2, 50, 60, 2, 50, 0.7)).not.toBeNull();
    expect(g.firstHit(40, 7.5, 50, 60, 7.5, 50, 0.7)).toBeNull();
    pole.smashed = true;
    expect(g.firstHit(40, 2, 50, 60, 2, 50, 0.7)).toBeNull();
  });

  it('indexes a real generated city and finds hits in it', () => {
    const world = createSim(42).state.world;
    const g = new OcclusionGrid(world.bounds, world.buildings);
    expect(g.boxCount).toBe(world.buildings.length);
    const b = world.buildings[0]!;
    const cx = (b.rect.minX + b.rect.maxX) / 2;
    const cz = (b.rect.minZ + b.rect.maxZ) / 2;
    expect(g.firstHit(cx - 60, 1, cz, cx, 1, cz, 0.5)).not.toBeNull();
  });
});

describe('chase camera with occlusion', () => {
  // A long wall behind the car: car at x = 0 facing +x (the camera sits behind it, towards -x), wall face at x = -4.
  const wallBehind: Building = { id: 2, rect: { minX: -30, maxX: -4, minZ: -40, maxZ: 40 }, height: 30, color: '#888888', zone: 'downtown' };
  const target = { x: 0, z: 0, heading: 0, velYaw: 0, speed: 0, angVel: 0, y: 0, mode: 'vehicle' as const };

  function settle(rig: CameraRig, frames = 90): void {
    for (let i = 0; i < frames; i++) rig.update(target, 1 / 60, i / 60);
  }

  it('keeps the camera out of a wall behind the car and no closer than the minimum distance (and the wall stays outside)', () => {
    const rig = new CameraRig();
    rig.setOccluders(new OcclusionGrid(bounds, [wallBehind]));
    rig.snap();
    settle(rig);
    const p = rig.camera.position;
    expect(p.x).toBeGreaterThan(-4);
    expect(Math.hypot(p.x - target.x, p.z - target.z)).toBeGreaterThanOrEqual(1.3);
    expect(p.y).toBeGreaterThan(3.2);
  });

  it('uses the full chase distance with nothing in the way', () => {
    const rig = new CameraRig();
    rig.setOccluders(new OcclusionGrid(bounds, []));
    rig.snap();
    settle(rig);
    expect(rig.camera.position.x).toBeLessThan(-7);
  });

  it('snaps (no slow slide through the scene) after a teleport', () => {
    const rig = new CameraRig();
    rig.setOccluders(new OcclusionGrid(bounds, [wallBehind]));
    rig.snap();
    settle(rig, 5);
    expect(rig.camera.position.x).toBeGreaterThan(-4);
  });

  it('never goes below the ground', () => {
    const rig = new CameraRig();
    rig.setOccluders(new OcclusionGrid(bounds, [wallBehind]));
    rig.snap();
    settle(rig, 2);
    expect(rig.camera.position.y).toBeGreaterThan(0.5);
  });
});
