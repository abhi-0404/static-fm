/**
 * Fixed layout of Port Halcyon: where the road grid, districts and landmarks sit.
 * The seed only changes buildings, ramps, props and traffic; the street plan itself is hand-designed so
 * landmarks always sit on a road and every district keeps its character.
 */
import type { Rect, ZoneKind } from './types';

export const WORLD_HALF = 360;
export const WORLD_BOUNDS: Rect = { minX: -WORLD_HALF, minZ: -WORLD_HALF, maxX: WORLD_HALF, maxZ: WORLD_HALF };

/** North-south roads (axis 'z'), west to east. */
export const ROAD_X = [-315, -225, -135, -45, 45, 135, 225, 315] as const;
/** East-west roads (axis 'x'), north to south. The last one is the coast boulevard. */
export const ROAD_Z = [-315, -225, -135, -45, 45, 135, 225] as const;

export const AVENUE_WIDTH = 16;
export const STREET_WIDTH = 11;
/** Pavement strip between the road edge and a building line. */
export const SIDEWALK = 4;

/** Water begins at this z (south coast). The pier road reaches past it. */
export const SHORE_Z = 275;
export const PIER_X = 45;
export const PIER_START_Z = 225;
export const PIER_END_Z = 335;
export const PIER_WIDTH = 14;

export const ROAD_X_NAMES = [
  'Mothball Lane',
  'Soggy Biscuit Avenue',
  'Tumbleweed Street',
  'Lamplighter Row',
  'Halcyon Promenade',
  'Pickle Street',
  'Crabapple Court',
  'Rustwater Parkway',
] as const;

export const ROAD_Z_NAMES = [
  'Gullible Street',
  'Gravy Boulevard',
  'Noodle Street',
  'Quokka Row',
  'Marmalade Avenue',
  'Wobble Street',
  'Sunbleach Boulevard',
] as const;

export const PIER_NAME = 'Halcyon Pier';

const AVENUES_X = new Set([1, 4, 7]);
const AVENUES_Z = new Set([1, 4, 6]);

export function roadWidthX(i: number): number {
  return AVENUES_X.has(i) ? AVENUE_WIDTH : STREET_WIDTH;
}

export function roadWidthZ(i: number): number {
  return AVENUES_Z.has(i) ? AVENUE_WIDTH : STREET_WIDTH;
}

export const DISTRICT_DEFS: { id: ZoneKind; name: string; rect: Rect }[] = [
  { id: 'hills', name: 'Larkspur Heights', rect: { minX: -360, minZ: -360, maxX: 360, maxZ: -225 } },
  { id: 'old_town', name: 'Old Marrow', rect: { minX: -360, minZ: -225, maxX: -135, maxZ: 360 } },
  { id: 'docks', name: 'Rustwater Docks', rect: { minX: 135, minZ: -225, maxX: 360, maxZ: 360 } },
  { id: 'downtown', name: 'Gleam Central', rect: { minX: -135, minZ: -225, maxX: 135, maxZ: 90 } },
  { id: 'beach', name: 'Sunbleach Strip', rect: { minX: -135, minZ: 90, maxX: 135, maxZ: 360 } },
];

/** Which district a ground point belongs to. Boundaries are shared, so this is a strict precedence chain. */
export function zoneAt(x: number, z: number): ZoneKind {
  if (z < -225) return 'hills';
  if (x < -135) return 'old_town';
  if (x > 135) return 'docks';
  if (z < 90) return 'downtown';
  return 'beach';
}

export interface LandmarkDef {
  id: string;
  name: string;
  blurb: string;
  x: number;
  z: number;
  /** When set, the nearest building is turned into the landmark's hero building with at least this height. */
  featureHeight?: number;
}

/** Every landmark sits on a road centre line, so a car can always reach it. */
export const LANDMARK_DEFS: LandmarkDef[] = [
  { id: 'radio_tower', name: 'STATIC FM Tower', blurb: 'the antenna that never stops talking', x: -45, z: -165, featureHeight: 120 },
  { id: 'pier', name: 'Halcyon Pier', blurb: 'a long wooden promise into the sea', x: 45, z: 285 },
  { id: 'lighthouse', name: 'Old Gullet Lighthouse', blurb: 'it guides ships and annoys seagulls', x: 315, z: 190, featureHeight: 70 },
  { id: 'neon_mall', name: 'Neon Bazaar Mall', blurb: 'three floors of sunglasses and regret', x: 100, z: -45, featureHeight: 30 },
  { id: 'fish_market', name: 'Slippery Fish Market', blurb: 'the freshest rumours in town', x: 225, z: 180, featureHeight: 12 },
  { id: 'observatory', name: 'Starcrumb Observatory', blurb: 'stargazing with a view of your crimes', x: 135, z: -270, featureHeight: 26 },
  { id: 'stadium', name: 'Bumblebee Stadium', blurb: 'home of the perpetually losing Bumblebees', x: -225, z: 0, featureHeight: 24 },
  { id: 'casino_boat', name: 'The Lucky Barnacle', blurb: 'a casino boat that has never left the dock', x: 45, z: 322 },
  { id: 'old_church', name: 'Saint Pretzel Church', blurb: 'bells, brunch and mild scandal', x: -225, z: -180, featureHeight: 34 },
  { id: 'skate_park', name: 'Kickflip Cove Skate Park', blurb: 'bruises are a love language here', x: -45, z: 180 },
  { id: 'container_yard', name: 'Stackhaven Container Yard', blurb: 'a maze of boxes and bad ideas', x: 315, z: -10, featureHeight: 16 },
  { id: 'hilltop_sign', name: 'The HALCYON Sign', blurb: 'big white letters, bigger egos', x: -225, z: -270, featureHeight: 18 },
  { id: 'police_hq', name: 'Halcyon Police HQ', blurb: 'where the donuts and the paperwork pile up', x: -45, z: 0, featureHeight: 28 },
  { id: 'burger_shack', name: 'Big Gravy Burger Shack', blurb: 'the gravy is a state secret', x: -100, z: 225, featureHeight: 8 },
  { id: 'clock_tower', name: 'Tick-Tock Clock Tower', blurb: 'always four minutes wrong', x: 90, z: -135, featureHeight: 48 },
  { id: 'respray', name: 'Spritz & Shine Respray', blurb: 'new paint, no questions, no receipts', x: -135, z: 90, featureHeight: 10 },
  { id: 'junkyard', name: 'Rusty Spoon Junkyard', blurb: 'one citizen\'s trash, another citizen\'s getaway car', x: 315, z: -150, featureHeight: 9 },
];

export interface Block {
  rect: Rect;
  /** Surrounded by roads on all four sides (the rim blocks and the beach row are not). */
  interior: boolean;
  /** Column / row index in the block grid (0 = west / north rim). */
  col: number;
  row: number;
}

/** All city blocks (the spaces between roads), including the rim and the beach row. */
export function computeBlocks(): Block[] {
  const xs = spans(ROAD_X, roadWidthX, -WORLD_HALF, WORLD_HALF);
  const zs = spans(ROAD_Z, roadWidthZ, -WORLD_HALF, WORLD_HALF);
  const blocks: Block[] = [];
  zs.forEach(([minZ, maxZ], row) => {
    xs.forEach(([minX, maxX], col) => {
      const interior = col >= 1 && col <= ROAD_X.length - 1 && row >= 1 && row <= ROAD_Z.length - 1;
      blocks.push({ rect: { minX, minZ, maxX, maxZ }, interior, col, row });
    });
  });
  return blocks;
}

function spans(
  lines: readonly number[],
  widthOf: (i: number) => number,
  lo: number,
  hi: number,
): [number, number][] {
  const out: [number, number][] = [];
  let start = lo;
  lines.forEach((c, i) => {
    out.push([start, c - widthOf(i) / 2]);
    start = c + widthOf(i) / 2;
  });
  out.push([start, hi]);
  return out;
}
