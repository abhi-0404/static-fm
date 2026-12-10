/** Procedural world generator for Port Halcyon. Same seed gives an identical world. */
import { Rng, hashString } from '../core/rng';
import { fillCity } from './cityGen';
import {
  DISTRICT_DEFS,
  LANDMARK_DEFS,
  PIER_END_Z,
  PIER_NAME,
  PIER_START_Z,
  PIER_WIDTH,
  PIER_X,
  ROAD_X,
  ROAD_X_NAMES,
  ROAD_Z,
  ROAD_Z_NAMES,
  SHORE_Z,
  WORLD_BOUNDS,
  computeBlocks,
  roadWidthX,
  roadWidthZ,
  zoneAt,
} from './layout';
import { distToRect } from './math';
import { computeIntersections } from './nav';
import type { Building, Landmark, Rect, Road, Vec2, WorldMap } from './types';

const LANDMARK_RADIUS = 22;
const RAMP_COUNT = 8;

/** Build the whole world map from a seed. */
export function generateWorld(seed: number): WorldMap {
  const rng = new Rng(hashString(`halcyon:${seed}`));
  const roads = buildRoads();
  const { buildings, parks } = fillCity(rng.fork(1), computeBlocks());
  const landmarks = LANDMARK_DEFS.map(
    (d): Landmark => ({
      id: d.id,
      name: d.name,
      blurb: d.blurb,
      pos: { x: d.x, z: d.z },
      radius: LANDMARK_RADIUS,
      zone: zoneAt(d.x, d.z),
    }),
  );
  promoteLandmarkBuildings(buildings, landmarks);
  return {
    seed,
    bounds: { ...WORLD_BOUNDS },
    roads,
    buildings,
    landmarks,
    districts: DISTRICT_DEFS.map((d) => ({ id: d.id, name: d.name, rect: { ...d.rect } })),
    water: buildWater(),
    ramps: buildRamps(rng.fork(2), roads),
    intersections: computeIntersections(roads),
    parks,
  };
}

function buildRoads(): Road[] {
  const roads: Road[] = [];
  const zTop = ROAD_Z[0];
  const zBottom = ROAD_Z[ROAD_Z.length - 1]!;
  const xLeft = ROAD_X[0];
  const xRight = ROAD_X[ROAD_X.length - 1]!;
  ROAD_X.forEach((x, i) => {
    roads.push({ id: roads.length, name: ROAD_X_NAMES[i]!, a: { x, z: zTop }, b: { x, z: zBottom }, width: roadWidthX(i), axis: 'z' });
  });
  ROAD_Z.forEach((z, i) => {
    roads.push({ id: roads.length, name: ROAD_Z_NAMES[i]!, a: { x: xLeft, z }, b: { x: xRight, z }, width: roadWidthZ(i), axis: 'x' });
  });
  roads.push({
    id: roads.length,
    name: PIER_NAME,
    a: { x: PIER_X, z: PIER_START_Z },
    b: { x: PIER_X, z: PIER_END_Z },
    width: PIER_WIDTH,
    axis: 'z',
  });
  return roads;
}

/** The sea, minus the pier deck. Cars that drive off the pier or the beach end up in one of these rects. */
function buildWater(): Rect[] {
  const b = WORLD_BOUNDS;
  const hw = PIER_WIDTH / 2;
  return [
    { minX: b.minX, minZ: SHORE_Z, maxX: PIER_X - hw, maxZ: b.maxZ },
    { minX: PIER_X + hw, minZ: SHORE_Z, maxX: b.maxX, maxZ: b.maxZ },
    { minX: PIER_X - hw, minZ: PIER_END_Z, maxX: PIER_X + hw, maxZ: b.maxZ },
  ];
}

/** Ramps sit mid-block on straight road sections, facing along the road. */
function buildRamps(rng: Rng, roads: readonly Road[]): WorldMap['ramps'] {
  const candidates: { road: Road; along: number }[] = [];
  for (const road of roads) {
    if (road.name === PIER_NAME) continue;
    const lines = road.axis === 'x' ? ROAD_X : ROAD_Z;
    for (let i = 0; i + 1 < lines.length; i++) {
      candidates.push({ road, along: (lines[i]! + lines[i + 1]!) / 2 });
    }
  }
  rng.shuffle(candidates);
  const ramps: WorldMap['ramps'] = [];
  const taken: Vec2[] = [];
  for (const c of candidates) {
    if (ramps.length >= RAMP_COUNT) break;
    const jitter = rng.range(-8, 8);
    const pos = c.road.axis === 'x' ? { x: c.along + jitter, z: c.road.a.z } : { x: c.road.a.x, z: c.along + jitter };
    if (taken.some((t) => Math.hypot(t.x - pos.x, t.z - pos.z) < 120)) continue;
    if (LANDMARK_DEFS.some((l) => Math.hypot(l.x - pos.x, l.z - pos.z) < 40)) continue;
    taken.push(pos);
    const forward = rng.chance(0.5);
    const heading = c.road.axis === 'x' ? (forward ? 0 : Math.PI) : forward ? Math.PI / 2 : -Math.PI / 2;
    ramps.push({ pos, heading, length: 9, width: 6 });
  }
  return ramps;
}

/** Turn the building nearest to each landmark into its hero building (taller, signed). */
function promoteLandmarkBuildings(buildings: Building[], landmarks: readonly Landmark[]): void {
  const used = new Set<number>();
  for (const def of LANDMARK_DEFS) {
    if (def.featureHeight === undefined) continue;
    const lm = landmarks.find((l) => l.id === def.id)!;
    let best: Building | null = null;
    let bestD = Infinity;
    for (const b of buildings) {
      if (used.has(b.id)) continue;
      const d = distToRect(b.rect, lm.pos.x, lm.pos.z);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (!best) continue;
    used.add(best.id);
    best.height = Math.max(best.height, def.featureHeight);
    best.sign = lm.name;
  }
}
