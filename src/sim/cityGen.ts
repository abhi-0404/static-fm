/** Fills the city blocks with buildings and parks. Deterministic given the Rng. */
import type { Rng } from '../core/rng';
import { type Block, SHORE_Z, SIDEWALK, zoneAt } from './layout';
import { insetRect } from './math';
import type { Building, Rect, ZoneKind } from './types';

interface ZoneStyle {
  /** Target lot edge length in metres. */
  lot: number;
  /** Probability a lot gets a building. */
  fill: number;
  minHeight: number;
  maxHeight: number;
  colors: string[];
}

const ZONE_STYLE: Record<ZoneKind, ZoneStyle> = {
  downtown: { lot: 34, fill: 1, minHeight: 22, maxHeight: 92, colors: ['#8fa3b8', '#a9b7c6', '#7c8da3', '#c4cfd9', '#6f8499', '#b5a8c9'] },
  old_town: { lot: 22, fill: 0.95, minHeight: 8, maxHeight: 19, colors: ['#e07a5f', '#f2cc8f', '#81b29a', '#e9a6a6', '#f4a261', '#7ec4cf', '#d4a5e0'] },
  docks: { lot: 38, fill: 0.88, minHeight: 7, maxHeight: 13, colors: ['#8d6e63', '#78909c', '#a1887f', '#607d8b', '#b0865a'] },
  hills: { lot: 30, fill: 0.3, minHeight: 5, maxHeight: 9, colors: ['#f5e6ca', '#e8d5b5', '#d9c3a0', '#cfe3d4', '#f0d9d0'] },
  beach: { lot: 24, fill: 0.3, minHeight: 4, maxHeight: 7, colors: ['#ffe29a', '#9ad7ff', '#ffb3c1', '#c8f0c0', '#fff3c4'] },
};

const SIGNS = [
  "Gizmo's Pawn Palace",
  'Soggy Pretzel Co.',
  'Nine Lives Pet Hotel',
  'Big Ron Tyres',
  'Lucky Noodle',
  'Moonbeam Laundromat',
  'Fizz & Crumb Bakery',
  'The Dented Kettle',
  'Dr. Smile Dental',
  'Bargain Barnacle',
  'Pixel Pete Arcade',
  'Wobbly Pete Pies',
  'Sunny Side Eggs',
  'Cheap Thrills Costumes',
  'Tropical Toast',
  'Kazoo City Music',
];

export interface CityFill {
  buildings: Building[];
  parks: Rect[];
}

/** How many interior blocks stay free of buildings as parks and plazas. */
const PARK_COUNT = 5;

/** Generate buildings for every block and choose the park blocks. */
export function fillCity(rng: Rng, blocks: readonly Block[]): CityFill {
  const parkIdx = chooseParks(rng, blocks);
  const buildings: Building[] = [];
  const parks: Rect[] = [];
  blocks.forEach((block, i) => {
    const area = insetRect(clipToLand(block), SIDEWALK);
    if (area.maxX - area.minX < 8 || area.maxZ - area.minZ < 8) return;
    if (parkIdx.has(i)) {
      parks.push(area);
      return;
    }
    const cx = (area.minX + area.maxX) / 2;
    const cz = (area.minZ + area.maxZ) / 2;
    buildings.push(...fillBlock(rng, area, zoneAt(cx, cz), buildings.length));
  });
  return { buildings, parks };
}

function clipToLand(block: Block): Rect {
  const r = block.rect;
  return { ...r, maxZ: Math.min(r.maxZ, SHORE_Z - 6) };
}

function chooseParks(rng: Rng, blocks: readonly Block[]): Set<number> {
  const candidates: number[] = [];
  blocks.forEach((b, i) => {
    const zone = zoneAt((b.rect.minX + b.rect.maxX) / 2, (b.rect.minZ + b.rect.maxZ) / 2);
    if (b.interior && (zone === 'downtown' || zone === 'old_town' || zone === 'beach')) candidates.push(i);
  });
  rng.shuffle(candidates);
  return new Set(candidates.slice(0, PARK_COUNT));
}

function fillBlock(rng: Rng, area: Rect, zone: ZoneKind, firstId: number): Building[] {
  const style = ZONE_STYLE[zone];
  const w = area.maxX - area.minX;
  const d = area.maxZ - area.minZ;
  const nx = Math.max(1, Math.round(w / style.lot));
  const nz = Math.max(1, Math.round(d / style.lot));
  const lotW = w / nx;
  const lotD = d / nz;
  const out: Building[] = [];
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      if (!rng.chance(style.fill)) continue;
      const lot: Rect = {
        minX: area.minX + ix * lotW,
        minZ: area.minZ + iz * lotD,
        maxX: area.minX + (ix + 1) * lotW,
        maxZ: area.minZ + (iz + 1) * lotD,
      };
      const rect = footprint(rng, lot, zone);
      if (!rect) continue;
      out.push(makeBuilding(rng, firstId + out.length, rect, zone));
    }
  }
  return out;
}

/** Building footprint inside a lot: alleys between lots, and small houses placed freely on sparse zones. */
function footprint(rng: Rng, lot: Rect, zone: ZoneKind): Rect | null {
  const alley = zone === 'downtown' ? 3 : 4;
  const inner = insetRect(lot, alley / 2);
  const w = inner.maxX - inner.minX;
  const d = inner.maxZ - inner.minZ;
  if (w < 6 || d < 6) return null;
  if (zone === 'hills' || zone === 'beach') {
    const hw = Math.min(w, rng.range(9, 15));
    const hd = Math.min(d, rng.range(9, 15));
    const x = rng.range(inner.minX, inner.maxX - hw);
    const z = rng.range(inner.minZ, inner.maxZ - hd);
    return { minX: x, minZ: z, maxX: x + hw, maxZ: z + hd };
  }
  return inner;
}

function makeBuilding(rng: Rng, id: number, rect: Rect, zone: ZoneKind): Building {
  const style = ZONE_STYLE[zone];
  const cx = (rect.minX + rect.maxX) / 2;
  const cz = (rect.minZ + rect.maxZ) / 2;
  let t = rng.next();
  if (zone === 'downtown') {
    // Taller towards the middle of downtown.
    const centrality = 1 - Math.min(1, Math.hypot(cx, cz + 70) / 190);
    t = Math.min(1, t * 0.55 + centrality * 0.6);
  }
  const height = Math.round(style.minHeight + (style.maxHeight - style.minHeight) * t);
  const building: Building = { id, rect, height, color: rng.pick(style.colors), zone };
  if ((zone === 'downtown' || zone === 'old_town') && rng.chance(0.35)) building.sign = rng.pick(SIGNS);
  return building;
}
