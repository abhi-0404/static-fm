/** Uniform-grid spatial indexes. Keep per-step neighbour queries cheap with dozens of agents and hundreds of statics. */
import type { Rect } from './types';

/**
 * Dynamic point index, rebuilt every step. Items are small integer ids (usually array indices).
 * Queries return candidates from every overlapped cell; callers filter by exact distance.
 */
export class PointGrid {
  private readonly cols: number;
  private readonly rows: number;
  private readonly head: Int32Array;
  private next: number[] = [];
  private ids: number[] = [];

  constructor(
    private readonly bounds: Rect,
    private readonly cell: number,
  ) {
    this.cols = Math.ceil((bounds.maxX - bounds.minX) / cell) + 1;
    this.rows = Math.ceil((bounds.maxZ - bounds.minZ) / cell) + 1;
    this.head = new Int32Array(this.cols * this.rows).fill(-1);
  }

  clear(): void {
    this.head.fill(-1);
    this.next.length = 0;
    this.ids.length = 0;
  }

  insert(id: number, x: number, z: number): void {
    const c = this.cellIndex(this.col(x), this.row(z));
    this.ids.push(id);
    this.next.push(this.head[c]!);
    this.head[c] = this.ids.length - 1;
  }

  /** Append candidate ids within `r` of (x, z) to `out` (which is cleared first) and return it. */
  query(x: number, z: number, r: number, out: number[]): number[] {
    out.length = 0;
    const c0 = this.col(x - r);
    const c1 = this.col(x + r);
    const r0 = this.row(z - r);
    const r1 = this.row(z + r);
    for (let cz = r0; cz <= r1; cz++) {
      for (let cx = c0; cx <= c1; cx++) {
        for (let n = this.head[this.cellIndex(cx, cz)]!; n !== -1; n = this.next[n]!) out.push(this.ids[n]!);
      }
    }
    return out;
  }

  private col(x: number): number {
    return Math.min(this.cols - 1, Math.max(0, Math.floor((x - this.bounds.minX) / this.cell)));
  }

  private row(z: number): number {
    return Math.min(this.rows - 1, Math.max(0, Math.floor((z - this.bounds.minZ) / this.cell)));
  }

  private cellIndex(cx: number, cz: number): number {
    return cz * this.cols + cx;
  }
}

/** Static rectangle index (buildings). Built once; a rect appears in every cell it overlaps. */
export class RectGrid {
  private readonly cols: number;
  private readonly rows: number;
  private readonly cells: number[][];
  private readonly stamp: Int32Array;
  private stampCounter = 0;

  constructor(
    private readonly bounds: Rect,
    private readonly cell: number,
    rects: readonly Rect[],
  ) {
    this.cols = Math.ceil((bounds.maxX - bounds.minX) / cell) + 1;
    this.rows = Math.ceil((bounds.maxZ - bounds.minZ) / cell) + 1;
    this.cells = Array.from({ length: this.cols * this.rows }, () => []);
    this.stamp = new Int32Array(rects.length);
    rects.forEach((r, i) => {
      for (let cz = this.row(r.minZ); cz <= this.row(r.maxZ); cz++) {
        for (let cx = this.col(r.minX); cx <= this.col(r.maxX); cx++) this.cells[cz * this.cols + cx]!.push(i);
      }
    });
  }

  /** Distinct indices of rects whose cells overlap the box. `out` is cleared first and returned. */
  query(minX: number, minZ: number, maxX: number, maxZ: number, out: number[]): number[] {
    out.length = 0;
    const mark = ++this.stampCounter;
    for (let cz = this.row(minZ); cz <= this.row(maxZ); cz++) {
      for (let cx = this.col(minX); cx <= this.col(maxX); cx++) {
        for (const i of this.cells[cz * this.cols + cx]!) {
          if (this.stamp[i] !== mark) {
            this.stamp[i] = mark;
            out.push(i);
          }
        }
      }
    }
    return out;
  }

  private col(x: number): number {
    return Math.min(this.cols - 1, Math.max(0, Math.floor((x - this.bounds.minX) / this.cell)));
  }

  private row(z: number): number {
    return Math.min(this.rows - 1, Math.max(0, Math.floor((z - this.bounds.minZ) / this.cell)));
  }
}
