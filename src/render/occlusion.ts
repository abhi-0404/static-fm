/**
 * Cheap camera occlusion: a uniform 2D grid over axis-aligned boxes (building footprints with a height, plus thin
 * lamp poles). A segment query only visits the grid cells under the segment, then does an exact slab test against
 * each candidate box. No three.js types and no mesh raycasting, so it is unit-testable in Node.
 */
import type { Building, Prop, Rect } from '../sim/types';

const CELL = 16;

interface Box {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  /** Top of the box (the bottom is the ground, y = 0). */
  height: number;
  /** When set, the box stops blocking once the prop is smashed. */
  prop?: Prop;
}

/** Half width of a lamp pole box (metres). */
const POLE_HALF = 0.4;
const POLE_HEIGHT = 6.5;
/** Lamp poles are thin, so they only get a small safety margin. */
const POLE_PAD = 0.3;

export class OcclusionGrid {
  private readonly boxes: Box[] = [];
  private readonly cells: number[][];
  private readonly cols: number;
  private readonly rows: number;
  private stamp: number[] = [];
  private pass = 0;
  private propsAdded = false;

  constructor(
    private readonly bounds: Rect,
    buildings: readonly Building[],
  ) {
    this.cols = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / CELL) + 1);
    this.rows = Math.max(1, Math.ceil((bounds.maxZ - bounds.minZ) / CELL) + 1);
    this.cells = Array.from({ length: this.cols * this.rows }, () => []);
    for (const b of buildings) this.add({ ...b.rect, height: b.height });
  }

  /** Add the lamp poles (once). Smashed poles stop blocking. */
  addProps(props: readonly Prop[]): void {
    if (this.propsAdded) return;
    this.propsAdded = true;
    for (const p of props) {
      if (p.kind !== 'lamp') continue;
      this.add({ minX: p.pos.x - POLE_HALF, maxX: p.pos.x + POLE_HALF, minZ: p.pos.z - POLE_HALF, maxZ: p.pos.z + POLE_HALF, height: POLE_HEIGHT, prop: p });
    }
  }

  get boxCount(): number {
    return this.boxes.length;
  }

  /**
   * Walk from (x0, y0, z0) towards (x1, y1, z1). Returns the fraction t in [0, 1] of the first point where the
   * segment enters a box grown by `pad` metres on every side, or null when the way is clear. A segment that
   * starts inside a grown box reports t = 0.
   */
  firstHit(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, pad: number): number | null {
    const c0 = this.col(Math.min(x0, x1) - pad);
    const c1 = this.col(Math.max(x0, x1) + pad);
    const r0 = this.row(Math.min(z0, z1) - pad);
    const r1 = this.row(Math.max(z0, z1) + pad);
    if (this.stamp.length !== this.boxes.length) this.stamp = new Array<number>(this.boxes.length).fill(0);
    const pass = ++this.pass;
    let best: number | null = null;
    for (let cz = r0; cz <= r1; cz++) {
      for (let cx = c0; cx <= c1; cx++) {
        for (const id of this.cells[cz * this.cols + cx]!) {
          if (this.stamp[id] === pass) continue;
          this.stamp[id] = pass;
          const box = this.boxes[id]!;
          if (box.prop?.smashed) continue;
          const t = hitBox(box, box.prop ? Math.min(pad, POLE_PAD) : pad, x0, y0, z0, x1, y1, z1);
          if (t !== null && (best === null || t < best)) best = t;
        }
      }
    }
    return best;
  }

  private add(box: Box): void {
    const id = this.boxes.length;
    this.boxes.push(box);
    const c0 = this.col(box.minX);
    const c1 = this.col(box.maxX);
    const r0 = this.row(box.minZ);
    const r1 = this.row(box.maxZ);
    for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) this.cells[cz * this.cols + cx]!.push(id);
  }

  private col(x: number): number {
    return Math.min(this.cols - 1, Math.max(0, Math.floor((x - this.bounds.minX) / CELL)));
  }

  private row(z: number): number {
    return Math.min(this.rows - 1, Math.max(0, Math.floor((z - this.bounds.minZ) / CELL)));
  }
}

/**
 * Entry fraction of the segment into the box grown by `pad`. When the segment starts inside the padding zone (a car
 * hugging a wall), the padding is shrunk until the start is outside, so the camera is not pinned to the car; a start
 * inside the box itself is ignored.
 */
function hitBox(b: Box, pad: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number | null {
  for (const p of [pad, pad * 0.5, 0]) {
    const inside = x0 > b.minX - p && x0 < b.maxX + p && z0 > b.minZ - p && z0 < b.maxZ + p && y0 > -p && y0 < b.height + p;
    if (!inside) return slab(b, p, x0, y0, z0, x1, y1, z1);
  }
  return null;
}

/** Segment against a box grown by `pad` (ground to height + pad). Returns the entry fraction or null. */
function slab(b: Box, pad: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number | null {
  let tMin = 0;
  let tMax = 1;
  const axes: [number, number, number, number][] = [
    [x0, x1 - x0, b.minX - pad, b.maxX + pad],
    [y0, y1 - y0, -pad, b.height + pad],
    [z0, z1 - z0, b.minZ - pad, b.maxZ + pad],
  ];
  for (const [o, d, lo, hi] of axes) {
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let t0 = (lo - o) / d;
    let t1 = (hi - o) / d;
    if (t0 > t1) [t0, t1] = [t1, t0];
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    if (tMin > tMax) return null;
  }
  return tMin;
}
