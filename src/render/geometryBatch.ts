import { BufferAttribute, BufferGeometry, Color } from 'three';

/**
 * Accumulates flat-shaded, vertex-coloured triangles so many small solids merge into one BufferGeometry
 * (one draw call). Normals are per face; colours are linear (THREE.Color already converts from sRGB hex).
 */
export class GeometryBatch {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];

  get vertexCount(): number {
    return this.pos.length / 3;
  }

  /** One triangle. Winding decides the face normal (right-hand rule). Per-vertex shade multiplies the colour. */
  tri(
    a: readonly number[],
    b: readonly number[],
    c: readonly number[],
    color: Color,
    shade: readonly [number, number, number] = [1, 1, 1],
  ): void {
    const ux = b[0]! - a[0]!;
    const uy = b[1]! - a[1]!;
    const uz = b[2]! - a[2]!;
    const vx = c[0]! - a[0]!;
    const vy = c[1]! - a[1]!;
    const vz = c[2]! - a[2]!;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    const pts = [a, b, c];
    for (let i = 0; i < 3; i++) {
      const p = pts[i]!;
      this.pos.push(p[0]!, p[1]!, p[2]!);
      this.nor.push(nx, ny, nz);
      const s = shade[i]!;
      this.col.push(color.r * s, color.g * s, color.b * s);
    }
  }

  /** Quad a,b,c,d (in order around the face); winding is flipped automatically so the front faces `normal`. */
  quad(
    a: readonly number[],
    b: readonly number[],
    c: readonly number[],
    d: readonly number[],
    normal: readonly [number, number, number],
    color: Color,
    shade: readonly [number, number, number, number] = [1, 1, 1, 1],
  ): void {
    const ux = b[0]! - a[0]!;
    const uy = b[1]! - a[1]!;
    const uz = b[2]! - a[2]!;
    const vx = c[0]! - a[0]!;
    const vy = c[1]! - a[1]!;
    const vz = c[2]! - a[2]!;
    const dot = (uy * vz - uz * vy) * normal[0] + (uz * vx - ux * vz) * normal[1] + (ux * vy - uy * vx) * normal[2];
    if (dot >= 0) {
      this.tri(a, b, c, color, [shade[0], shade[1], shade[2]]);
      this.tri(a, c, d, color, [shade[0], shade[2], shade[3]]);
    } else {
      this.tri(a, c, b, color, [shade[0], shade[2], shade[1]]);
      this.tri(a, d, c, color, [shade[0], shade[3], shade[2]]);
    }
  }

  /** Axis-aligned box from base centre (cx, y0, cz). Sides darken towards the bottom for a cheap ambient-occlusion look. */
  box(
    cx: number,
    y0: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    color: Color,
    bottomShade = 0.78,
    skipBottom = true,
  ): void {
    const x0 = cx - sx / 2;
    const x1 = cx + sx / 2;
    const z0 = cz - sz / 2;
    const z1 = cz + sz / 2;
    const y1 = y0 + sy;
    const b = bottomShade;
    // top
    this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0], color, [1.08, 1.08, 1.08, 1.08]);
    // +x / -x
    this.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], color, [b, b, 1, 1]);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], color, [b, b, 1, 1]);
    // +z / -z
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], color, [b, b, 1, 1]);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], color, [b, b, 1, 1]);
    if (!skipBottom) this.quad([x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [0, -1, 0], color, [b, b, b, b]);
  }

  /** Upright (frustum) cylinder or cone: radius rBottom at y0 to rTop at y0 + h. */
  cylinder(
    cx: number,
    y0: number,
    cz: number,
    rBottom: number,
    rTop: number,
    h: number,
    segments: number,
    color: Color,
    capTop = true,
  ): void {
    const y1 = y0 + h;
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      const p00 = [cx + Math.cos(a0) * rBottom, y0, cz + Math.sin(a0) * rBottom];
      const p01 = [cx + Math.cos(a1) * rBottom, y0, cz + Math.sin(a1) * rBottom];
      const p10 = [cx + Math.cos(a0) * rTop, y1, cz + Math.sin(a0) * rTop];
      const p11 = [cx + Math.cos(a1) * rTop, y1, cz + Math.sin(a1) * rTop];
      this.quad(p00, p01, p11, p10, [Math.cos(am), 0.2, Math.sin(am)], color, [0.8, 0.8, 1, 1]);
      if (capTop && rTop > 0.001) this.tri([cx, y1, cz], p11, p10, color, [1.05, 1.05, 1.05]);
    }
  }

  /** Finish into a BufferGeometry ready for a Mesh or InstancedMesh. */
  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
