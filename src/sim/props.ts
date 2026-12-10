/** Street furniture: generation on sidewalks, and the physics of props that get smashed and fly off. */
import { Rng, hashString } from '../core/rng';
import type { PropKind } from '../core/events';
import { computeBlocks, WORLD_BOUNDS } from './layout';
import { PointGrid } from './spatial';
import type { Prop, Rect, Vec2, WorldMap } from './types';

export const PROP_COUNT = 320;

/** Collision radius of each prop kind, and how much it slows a car that smashes it (fraction of speed lost). */
export const PROP_TRAITS: Record<PropKind, { radius: number; drag: number }> = {
  hydrant: { radius: 0.45, drag: 0.04 },
  mailbox: { radius: 0.5, drag: 0.04 },
  bench: { radius: 0.9, drag: 0.05 },
  fruit_stand: { radius: 1.1, drag: 0.03 },
  cone: { radius: 0.35, drag: 0.005 },
  trash_can: { radius: 0.45, drag: 0.02 },
  lamp: { radius: 0.4, drag: 0.07 },
};

const KIND_WEIGHTS: [PropKind, number][] = [
  ['lamp', 22],
  ['trash_can', 17],
  ['cone', 15],
  ['hydrant', 12],
  ['mailbox', 12],
  ['bench', 14],
  ['fruit_stand', 8],
];

/** Distance of the sidewalk prop line from the road edge. */
const CURB_OFFSET = 1.6;

/** Scatter props along block edges. Positions sit on the sidewalk, clear of intersections. */
export function generateProps(world: WorldMap, count = PROP_COUNT): Prop[] {
  const rng = new Rng(hashString(`props:${world.seed}`));
  const blocks = computeBlocks().filter((b) => b.interior);
  const props: Prop[] = [];
  const total = KIND_WEIGHTS.reduce((s, [, w]) => s + w, 0);
  let guard = 0;
  while (props.length < count && guard++ < count * 20) {
    const block = rng.pick(blocks).rect;
    const pos = sidewalkSpot(rng, block);
    if (props.some((p) => Math.abs(p.pos.x - pos.x) < 3 && Math.abs(p.pos.z - pos.z) < 3)) continue;
    let roll = rng.next() * total;
    let kind: PropKind = 'lamp';
    for (const [k, w] of KIND_WEIGHTS) {
      if ((roll -= w) < 0) {
        kind = k;
        break;
      }
    }
    props.push({ id: props.length, kind, pos, smashed: false, vel: { x: 0, z: 0 }, spin: 0 });
  }
  return props;
}

function sidewalkSpot(rng: Rng, r: Rect): Vec2 {
  const margin = 7;
  const side = rng.int(0, 3);
  const along = rng.next();
  if (side === 0) return { x: r.minX + margin + along * (r.maxX - r.minX - 2 * margin), z: r.minZ + CURB_OFFSET };
  if (side === 1) return { x: r.minX + margin + along * (r.maxX - r.minX - 2 * margin), z: r.maxZ - CURB_OFFSET };
  if (side === 2) return { x: r.minX + CURB_OFFSET, z: r.minZ + margin + along * (r.maxZ - r.minZ - 2 * margin) };
  return { x: r.maxX - CURB_OFFSET, z: r.minZ + margin + along * (r.maxZ - r.minZ - 2 * margin) };
}

/** Spatial index plus flight update for props. Smashed props leave the index and slide to a stop. */
export class PropField {
  private readonly grid: PointGrid;
  private readonly flying = new Set<Prop>();

  constructor(readonly props: Prop[]) {
    this.grid = new PointGrid(WORLD_BOUNDS, 24);
    props.forEach((p, i) => this.grid.insert(i, p.pos.x, p.pos.z));
  }

  /** Candidate props near a point (includes smashed ones; callers skip them). `out` is cleared first. */
  nearby(x: number, z: number, r: number, out: number[]): number[] {
    return this.grid.query(x, z, r, out);
  }

  /** Knock a prop loose with the given launch velocity. */
  smash(prop: Prop, vx: number, vz: number, spin: number): void {
    prop.smashed = true;
    prop.vel = { x: vx, z: vz };
    prop.spin = spin;
    this.flying.add(prop);
  }

  /** Advance flying props one step with friction until they stop. */
  update(dt: number): void {
    for (const p of this.flying) {
      p.pos.x += p.vel.x * dt;
      p.pos.z += p.vel.z * dt;
      const k = Math.exp(-2.2 * dt);
      p.vel.x *= k;
      p.vel.z *= k;
      p.spin *= k;
      if (Math.hypot(p.vel.x, p.vel.z) < 0.08) {
        p.vel.x = 0;
        p.vel.z = 0;
        p.spin = 0;
        this.flying.delete(p);
      }
    }
  }
}
