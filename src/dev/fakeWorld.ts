/**
 * Dev-only fake city for developing and testing the renderer and UI without the real simulation (`?fake=1`).
 * Builds a plausible WorldMap and an initial SimState: grid roads, blocks of buildings, landmarks, water, ramps,
 * parked and moving vehicles, pedestrians and street props.
 */
import type { PropKind } from '../core/events';
import { Rng } from '../core/rng';
import type { Building, District, Landmark, Pedestrian, PlayerState, Prop, Rect, Road, SimState, Vec2, Vehicle, VehicleModel, WorldMap, ZoneKind } from '../sim/types';

const HALF = 300;
const ROADS = [-225, -75, 75, 225];
const ROAD_W = 14;
const SHORE_Z = 235;

const SIGNS = ['Mako Ramen', 'Neon Pearl', 'Vesta Motors', 'Halcyon Bank', 'Coral Cafe', 'Surf & Turf', 'Pixel Arcade', 'Dockside Bar', 'Lumen Hotel', 'Tide Records', 'Moon Noodle', 'Kite Pharmacy'];
const COLORS = ['#c86a4a', '#4a7fc8', '#9a5ac8', '#d8b04a', '#4ac89a', '#c84a7a', '#8a8fa8', '#e07a5a', '#5a8a9a'];

export const FAKE_MODELS: Record<string, VehicleModel> = {
  compact: { id: 'comet', name: 'Vesta Comet', length: 3.8, width: 1.75, maxSpeed: 40, accel: 14, grip: 1, mass: 1000, kind: 'compact' },
  sedan: { id: 'meridian', name: 'Halden Meridian', length: 4.5, width: 1.85, maxSpeed: 46, accel: 14, grip: 1, mass: 1400, kind: 'sedan' },
  muscle: { id: 'razor', name: 'Torque Razor', length: 4.7, width: 1.95, maxSpeed: 58, accel: 20, grip: 0.9, mass: 1700, kind: 'muscle' },
  van: { id: 'hauler', name: 'Ferro Hauler', length: 4.9, width: 2.0, maxSpeed: 36, accel: 10, grip: 0.9, mass: 2200, kind: 'van' },
  police: { id: 'patrol', name: 'Civic Patrol', length: 4.6, width: 1.9, maxSpeed: 52, accel: 17, grip: 1.1, mass: 1600, kind: 'police' },
  taxi: { id: 'cab', name: 'Sol Cab', length: 4.5, width: 1.85, maxSpeed: 40, accel: 13, grip: 1, mass: 1450, kind: 'taxi' },
};

function zoneAt(x: number, z: number): ZoneKind {
  if (z > 150) return 'beach';
  if (z < -150) return 'hills';
  if (x > 150) return 'docks';
  if (x < -150) return 'old_town';
  return 'downtown';
}

/** Build the fake city. Deterministic for a seed. */
export function createFakeWorld(seed: number): WorldMap {
  const rng = new Rng(seed);
  const bounds: Rect = { minX: -HALF, minZ: -HALF, maxX: HALF, maxZ: HALF };
  const roads: Road[] = [];
  let id = 0;
  for (const x of ROADS) roads.push({ id: id++, name: `${['Aster', 'Brine', 'Cobalt', 'Dune'][ROADS.indexOf(x)]} Avenue`, a: { x, z: -HALF }, b: { x, z: HALF }, width: ROAD_W, axis: 'z' });
  for (const z of ROADS) roads.push({ id: id++, name: `${['First', 'Second', 'Third', 'Fourth'][ROADS.indexOf(z)]} Street`, a: { x: -HALF, z }, b: { x: HALF, z }, width: ROAD_W, axis: 'x' });

  const intersections: Vec2[] = [];
  for (const x of ROADS) for (const z of ROADS) intersections.push({ x, z });

  const edges = [-HALF, ...ROADS, HALF];
  const landmarkBlocks = new Set(['1,1', '3,2', '0,3', '2,0', '4,4']);
  const landmarks: Landmark[] = [];
  const buildings: Building[] = [];
  let bid = 0;
  const names = [
    ['Rooftop Pool', 'A pool above the clouds'],
    ['Halcyon Pier', 'Rickety boards over the black water'],
    ['Old Clocktower', 'Stopped at 8:08 since forever'],
    ['Neon Gardens', 'Glow-bulbs and street food'],
    ['Container Yard', 'Stacks of rusting steel boxes'],
  ];
  let lm = 0;
  for (let i = 0; i < edges.length - 1; i++) {
    for (let j = 0; j < edges.length - 1; j++) {
      const x0 = edges[i]! + (i === 0 ? 8 : ROAD_W / 2 + 5);
      const x1 = edges[i + 1]! - (i === edges.length - 2 ? 8 : ROAD_W / 2 + 5);
      const z0 = edges[j]! + (j === 0 ? 8 : ROAD_W / 2 + 5);
      const z1 = edges[j + 1]! - (j === edges.length - 2 ? 8 : ROAD_W / 2 + 5);
      if (z0 > SHORE_Z - 10) continue;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const zone = zoneAt(cx, cz);
      if (landmarkBlocks.has(`${i},${j}`) && lm < names.length) {
        const [name, blurb] = names[lm]!;
        landmarks.push({ id: name!.toLowerCase().replace(/\W+/g, '_'), name: name!, blurb: blurb!, pos: { x: cx, z: cz }, radius: 20, zone });
        lm++;
        continue;
      }
      const lots = 2;
      const w = (x1 - x0) / lots;
      const d = (z1 - z0) / lots;
      for (let a = 0; a < lots; a++) {
        for (let b = 0; b < lots; b++) {
          const margin = 2 + rng.range(0, 3);
          const rect: Rect = { minX: x0 + a * w + margin, maxX: x0 + (a + 1) * w - margin, minZ: z0 + b * d + margin, maxZ: z0 + (b + 1) * d - margin };
          const baseH = zone === 'downtown' ? 22 : zone === 'beach' ? 7 : zone === 'docks' ? 9 : zone === 'old_town' ? 12 : 8;
          const b0: Building = {
            id: bid++,
            rect,
            height: baseH + rng.range(0, zone === 'downtown' ? 40 : 10),
            color: rng.pick(COLORS),
            zone,
          };
          if (rng.chance(0.55)) b0.sign = rng.pick(SIGNS);
          buildings.push(b0);
        }
      }
    }
  }

  const districts: District[] = [
    { id: 'downtown', name: 'Downtown', rect: { minX: -150, maxX: 150, minZ: -150, maxZ: 150 } },
    { id: 'docks', name: 'The Docks', rect: { minX: 150, maxX: HALF, minZ: -150, maxZ: 150 } },
    { id: 'old_town', name: 'Old Town', rect: { minX: -HALF, maxX: -150, minZ: -150, maxZ: 150 } },
    { id: 'hills', name: 'Cinder Hills', rect: { minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: -150 } },
    { id: 'beach', name: 'Pearl Beach', rect: { minX: -HALF, maxX: HALF, minZ: 150, maxZ: HALF } },
  ];

  return {
    seed,
    bounds,
    roads,
    buildings,
    landmarks,
    districts,
    water: [{ minX: -HALF - 200, maxX: HALF + 200, minZ: SHORE_Z, maxZ: HALF + 300 }],
    ramps: [
      { pos: { x: 0, z: -30 }, heading: 0, length: 8, width: 6 },
      { pos: { x: 75, z: 120 }, heading: Math.PI / 2, length: 8, width: 6 },
    ],
    intersections,
  };
}

function randomVehicle(rng: Rng, id: number, world: WorldMap, role: Vehicle['role']): Vehicle {
  const model = role === 'police' ? FAKE_MODELS.police! : rng.pick(Object.values(FAKE_MODELS).filter((m) => m.kind !== 'police'));
  const road = rng.pick(world.roads);
  const lane = (rng.chance(0.5) ? 1 : -1) * 3.2;
  const t = rng.range(-250, 250);
  const heading = road.axis === 'x' ? (lane > 0 ? Math.PI : 0) : lane > 0 ? -Math.PI / 2 : Math.PI / 2;
  const pos = road.axis === 'x' ? { x: t, z: road.a.z + lane } : { x: road.a.x - lane, z: t };
  return {
    id,
    model,
    color: role === 'police' ? '#1e2230' : rng.pick(COLORS),
    role,
    pos,
    heading,
    vel: { x: 0, z: 0 },
    angVel: 0,
    steer: 0,
    damage: role === 'traffic' && rng.chance(0.1) ? 0.7 : 0,
    airY: 0,
    airVelY: 0,
    sirenOn: false,
  };
}

/** Initial SimState for the fake city (player starts in a car at the central crossing). */
export function createFakeState(world: WorldMap, seed: number): SimState {
  const rng = new Rng(seed + 1);
  const vehicles: Vehicle[] = [];
  const player = randomVehicle(rng, 1, world, 'player');
  player.model = FAKE_MODELS.muscle!;
  player.color = '#ff4a7a';
  player.pos = { x: -75 + 3.2, z: 20 };
  player.heading = -Math.PI / 2;
  player.damage = 0;
  vehicles.push(player);
  for (let i = 0; i < 24; i++) vehicles.push(randomVehicle(rng, 10 + i, world, i % 3 === 0 ? 'parked' : 'traffic'));
  vehicles.push(randomVehicle(rng, 90, world, 'police'), randomVehicle(rng, 91, world, 'police'));

  const peds: Pedestrian[] = [];
  for (let i = 0; i < 50; i++) {
    const road = rng.pick(world.roads);
    const side = (rng.chance(0.5) ? 1 : -1) * (ROAD_W / 2 + 2);
    const t = rng.range(-280, 280);
    peds.push({
      id: i + 1,
      pos: road.axis === 'x' ? { x: t, z: road.a.z + side } : { x: road.a.x + side, z: t },
      heading: road.axis === 'x' ? (rng.chance(0.5) ? 0 : Math.PI) : rng.chance(0.5) ? Math.PI / 2 : -Math.PI / 2,
      speed: rng.range(0.8, 1.6),
      color: rng.pick(['#ff5a8a', '#5ab4ff', '#ffd84a', '#7dff6a', '#b06bff']),
      panic: 0,
    });
  }

  const kinds: PropKind[] = ['hydrant', 'mailbox', 'bench', 'fruit_stand', 'cone', 'trash_can', 'lamp', 'lamp'];
  const props: Prop[] = [];
  for (let i = 0; i < 260; i++) {
    const road = rng.pick(world.roads);
    const side = (rng.chance(0.5) ? 1 : -1) * (ROAD_W / 2 + 1.2);
    const t = rng.range(-280, 280);
    props.push({
      id: i + 1,
      kind: rng.pick(kinds),
      pos: road.axis === 'x' ? { x: t, z: road.a.z + side } : { x: road.a.x + side, z: t },
      smashed: false,
      vel: { x: 0, z: 0 },
      spin: rng.range(-8, 8),
    });
  }

  const ps: PlayerState = { mode: 'vehicle', pos: { ...player.pos }, heading: player.heading, vehicleId: player.id, cash: 1200, heat: 0, busted: false, unseenFor: 99 };
  return {
    time: 0,
    tick: 0,
    world,
    player: ps,
    vehicles,
    peds,
    props,
    gig: null,
    offers: [],
    stats: { crashes: 0, nearMisses: 0, propsSmashed: 0, carsTaken: 0, chasesEscaped: 0, busts: 0, gigsDone: 0, topSpeed: 0, distance: 0, airTime: 0 },
    street: 'Brine Avenue',
    district: 'Downtown',
  };
}
