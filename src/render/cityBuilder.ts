import * as THREE from 'three';
import type { Building, Rect, Road, Vec2, WorldMap, ZoneKind } from '../sim/types';
import { GeometryBatch } from './geometryBatch';
import { SignAtlas, type SignUv } from './signAtlas';
import type { DayEnv } from './sky';

/** Edge length of one merged static-geometry chunk in metres. */
export const CHUNK = 64;

const ZONE_GROUND: Record<ZoneKind, string> = {
  downtown: '#34344a',
  docks: '#46454f',
  beach: '#e2c58c',
  hills: '#3d6a49',
  old_town: '#6d5446',
};
const ROAD_COLOR = '#23232f';
const SIDEWALK_COLOR = '#8b89a0';
const MARKING_COLOR = '#f2e8b0';
const CROSSWALK_COLOR = '#e8e8f0';

const Y_DISTRICT = 0.04;
const Y_SIDEWALK = 0.2;
const Y_ROAD = 0.24;
const Y_MARK = 0.28;

interface ChunkAcc {
  cx: number;
  cz: number;
  solid: GeometryBatch;
  windows: GeometryBatch;
  signPos: number[];
  signUv: number[];
}

/** One built chunk: a Group of up to three meshes (solid, windows, signs) sharing materials. */
export interface CityChunk {
  group: THREE.Group;
  center: THREE.Vector3;
}

/**
 * Builds the static city from the WorldMap: ground, roads, buildings with window grids, neon signs and
 * landmark totems, merged per 64 m chunk (3 draw calls per chunk). Windows, signs glow with the night factor.
 */
export class City {
  readonly group = new THREE.Group();
  readonly chunks: CityChunk[] = [];

  private readonly solidMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private readonly windowMat: THREE.MeshBasicMaterial;
  private readonly signMat: THREE.MeshBasicMaterial;
  private readonly atlas = new SignAtlas();
  private readonly uniforms = { uNight: { value: 0 }, uDaylight: { value: 1 } };
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly acc = new Map<number, ChunkAcc>();
  private readonly originX: number;
  private readonly originZ: number;
  private readonly cols: number;
  private readonly rows: number;
  private readonly cache = new Map<string, THREE.Color>();

  constructor(private readonly world: WorldMap) {
    this.originX = world.bounds.minX;
    this.originZ = world.bounds.minZ;
    this.cols = Math.max(1, Math.ceil((world.bounds.maxX - world.bounds.minX) / CHUNK));
    this.rows = Math.max(1, Math.ceil((world.bounds.maxZ - world.bounds.minZ) / CHUNK));

    this.windowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.windowMat.onBeforeCompile = (shader) => {
      shader.uniforms.uNight = this.uniforms.uNight;
      shader.uniforms.uDaylight = this.uniforms.uDaylight;
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform float uNight;\nuniform float uDaylight;\nvoid main() {')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float lit = step(0.8, vColor.r + vColor.g + vColor.b);
          vec3 glass = vec3(0.10, 0.15, 0.24) * (0.45 + 0.9 * uDaylight);
          diffuseColor.rgb = mix(glass, vColor.rgb * 1.15, lit * uNight);`,
        );
    };
    this.signMat = new THREE.MeshBasicMaterial({ map: this.atlas.texture });

    this.buildGround();
    this.buildRoads();
    for (const b of world.buildings) this.addBuilding(b);
    for (const l of world.landmarks) this.addLandmark(l.pos, l.radius, l.name, l.zone);
    this.addBackdrop();
    this.finish();
  }

  /** Set glow from the day clock. */
  setEnv(env: DayEnv): void {
    this.uniforms.uNight.value = env.night;
    this.uniforms.uDaylight.value = env.daylight;
    this.signMat.color.setScalar(0.55 + 0.75 * env.night);
  }

  /** Hide chunks beyond `distance` metres of the camera (frustum culling handles the rest). */
  cull(camX: number, camZ: number, distance: number): void {
    const limit = distance + CHUNK;
    const l2 = limit * limit;
    for (const c of this.chunks) {
      const dx = c.center.x - camX;
      const dz = c.center.z - camZ;
      c.group.visible = dx * dx + dz * dz < l2;
    }
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.solidMat.dispose();
    this.windowMat.dispose();
    this.signMat.dispose();
    this.atlas.dispose();
  }

  // ---------- ground and roads ----------

  private color(hex: string): THREE.Color {
    let c = this.cache.get(hex);
    if (!c) this.cache.set(hex, (c = new THREE.Color(hex)));
    return c;
  }

  private chunkAt(cx: number, cz: number): ChunkAcc {
    const key = cz * this.cols + cx;
    let a = this.acc.get(key);
    if (!a) {
      a = { cx, cz, solid: new GeometryBatch(), windows: new GeometryBatch(), signPos: [], signUv: [] };
      this.acc.set(key, a);
    }
    return a;
  }

  private chunkIndexOf(x: number, z: number): ChunkAcc {
    const cx = THREE.MathUtils.clamp(Math.floor((x - this.originX) / CHUNK), 0, this.cols - 1);
    const cz = THREE.MathUtils.clamp(Math.floor((z - this.originZ) / CHUNK), 0, this.rows - 1);
    return this.chunkAt(cx, cz);
  }

  /** Flat horizontal rectangle at height y, split along chunk borders so every chunk culls on its own. */
  private groundRect(r: Rect, y: number, color: THREE.Color): void {
    const b = this.world.bounds;
    const minX = Math.max(r.minX, b.minX);
    const maxX = Math.min(r.maxX, b.maxX);
    const minZ = Math.max(r.minZ, b.minZ);
    const maxZ = Math.min(r.maxZ, b.maxZ);
    if (maxX <= minX || maxZ <= minZ) return;
    const cx0 = Math.floor((minX - this.originX) / CHUNK);
    const cx1 = Math.min(this.cols - 1, Math.floor((maxX - this.originX - 1e-6) / CHUNK));
    const cz0 = Math.floor((minZ - this.originZ) / CHUNK);
    const cz1 = Math.min(this.rows - 1, Math.floor((maxZ - this.originZ - 1e-6) / CHUNK));
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const x0 = Math.max(minX, this.originX + cx * CHUNK);
        const x1 = Math.min(maxX, this.originX + (cx + 1) * CHUNK);
        const z0 = Math.max(minZ, this.originZ + cz * CHUNK);
        const z1 = Math.min(maxZ, this.originZ + (cz + 1) * CHUNK);
        if (x1 - x0 < 1e-4 || z1 - z0 < 1e-4) continue;
        this.chunkAt(cx, cz).solid.quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], [0, 1, 0], color);
      }
    }
  }

  private buildGround(): void {
    this.groundRect(this.world.bounds, 0, this.color(ZONE_GROUND.downtown));
    for (const d of this.world.districts) this.groundRect(d.rect, Y_DISTRICT, this.color(ZONE_GROUND[d.id]));
  }

  private roadRect(r: Road): Rect {
    const hw = r.width / 2;
    return {
      minX: Math.min(r.a.x, r.b.x) - (r.axis === 'x' ? 0 : hw),
      maxX: Math.max(r.a.x, r.b.x) + (r.axis === 'x' ? 0 : hw),
      minZ: Math.min(r.a.z, r.b.z) - (r.axis === 'z' ? 0 : hw),
      maxZ: Math.max(r.a.z, r.b.z) + (r.axis === 'z' ? 0 : hw),
    };
  }

  private buildRoads(): void {
    const roads = this.world.roads;
    const walk = this.color(SIDEWALK_COLOR);
    const asphalt = this.color(ROAD_COLOR);
    const mark = this.color(MARKING_COLOR);
    const SIDE = 3.4;
    for (const r of roads) {
      const rr = this.roadRect(r);
      if (r.axis === 'x') {
        this.groundRect({ ...rr, minZ: rr.minZ - SIDE, maxZ: rr.minZ }, Y_SIDEWALK, walk);
        this.groundRect({ ...rr, minZ: rr.maxZ, maxZ: rr.maxZ + SIDE }, Y_SIDEWALK, walk);
      } else {
        this.groundRect({ ...rr, minX: rr.minX - SIDE, maxX: rr.minX }, Y_SIDEWALK, walk);
        this.groundRect({ ...rr, minX: rr.maxX, maxX: rr.maxX + SIDE }, Y_SIDEWALK, walk);
      }
    }
    for (const r of roads) this.groundRect(this.roadRect(r), Y_ROAD, asphalt);
    for (const r of roads) this.addCentreLine(r, roads, mark);
    for (const p of this.world.intersections) this.addCrosswalks(p, roads);
  }

  private addCentreLine(r: Road, roads: Road[], color: THREE.Color): void {
    const DASH = 3;
    const GAP = 3.5;
    const half = 0.12;
    const lo = r.axis === 'x' ? Math.min(r.a.x, r.b.x) : Math.min(r.a.z, r.b.z);
    const hi = r.axis === 'x' ? Math.max(r.a.x, r.b.x) : Math.max(r.a.z, r.b.z);
    const fixed = r.axis === 'x' ? r.a.z : r.a.x;
    for (let t = lo + 2; t + DASH < hi - 2; t += DASH + GAP) {
      const mid = t + DASH / 2;
      let blocked = false;
      for (const o of roads) {
        if (o.axis === r.axis) continue;
        const oFixed = o.axis === 'x' ? o.a.z : o.a.x;
        const oLo = o.axis === 'x' ? Math.min(o.a.x, o.b.x) : Math.min(o.a.z, o.b.z);
        const oHi = o.axis === 'x' ? Math.max(o.a.x, o.b.x) : Math.max(o.a.z, o.b.z);
        if (fixed >= oLo - 1 && fixed <= oHi + 1 && Math.abs(mid - oFixed) < o.width / 2 + 5) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      this.groundRect(
        r.axis === 'x'
          ? { minX: t, maxX: t + DASH, minZ: fixed - half, maxZ: fixed + half }
          : { minX: fixed - half, maxX: fixed + half, minZ: t, maxZ: t + DASH },
        Y_MARK,
        color,
      );
    }
  }

  private addCrosswalks(p: Vec2, roads: Road[]): void {
    const color = this.color(CROSSWALK_COLOR);
    const spanX = roads.find((r) => r.axis === 'x' && Math.abs(r.a.z - p.z) < 1);
    const spanZ = roads.find((r) => r.axis === 'z' && Math.abs(r.a.x - p.x) < 1);
    if (!spanX || !spanZ) return;
    const wz = spanX.width; // extent of the x-axis road in z
    const wx = spanZ.width;
    const arm = 2.6;
    for (const sx of [-1, 1]) {
      const cx = p.x + sx * (wx / 2 + arm);
      for (let z = p.z - wz / 2 + 0.8; z < p.z + wz / 2 - 0.5; z += 1.3) {
        this.groundRect({ minX: cx - 1.3, maxX: cx + 1.3, minZ: z, maxZ: z + 0.7 }, Y_MARK, color);
      }
    }
    for (const sz of [-1, 1]) {
      const cz = p.z + sz * (wz / 2 + arm);
      for (let x = p.x - wx / 2 + 0.8; x < p.x + wx / 2 - 0.5; x += 1.3) {
        this.groundRect({ minX: x, maxX: x + 0.7, minZ: cz - 1.3, maxZ: cz + 1.3 }, Y_MARK, color);
      }
    }
  }

  // ---------- buildings ----------

  private addBuilding(b: Building): void {
    const r = b.rect;
    const cx = (r.minX + r.maxX) / 2;
    const cz = (r.minZ + r.maxZ) / 2;
    const w = r.maxX - r.minX;
    const d = r.maxZ - r.minZ;
    const acc = this.chunkIndexOf(cx, cz);
    const base = this.color(b.color);
    const rnd = hashRng(b.id * 7919 + 13);

    // Darker storefront band, wall, lighter cornice, roof furniture.
    const band = base.clone().multiplyScalar(0.62);
    acc.solid.box(cx, 0, cz, w + 0.3, 3.2, d + 0.3, band, 0.8);
    acc.solid.box(cx, 3.2, cz, w, b.height - 3.2, d, base, 0.72);
    const trim = base.clone().multiplyScalar(1.25);
    acc.solid.box(cx, b.height - 0.5, cz, w + 0.5, 0.5, d + 0.5, trim, 0.9);
    if (b.height > 24 && w > 9 && d > 9) {
      acc.solid.box(cx, b.height, cz, w * 0.6, 4, d * 0.6, base.clone().multiplyScalar(0.9), 0.8);
    }
    if (b.height > 10 && rnd() < 0.7) {
      const unit = this.color('#6c6a80');
      acc.solid.box(cx + (rnd() - 0.5) * w * 0.4, b.height + 0.1, cz + (rnd() - 0.5) * d * 0.4, 2.2, 1.2, 1.6, unit, 0.8);
    }
    if (b.height > 18 && rnd() < 0.35) {
      acc.solid.cylinder(cx, b.height, cz, 0.12, 0.05, 5 + rnd() * 4, 4, this.color('#9c9cb0'));
    }

    this.addWindows(b, acc, w, d, cx, cz);
    if (b.sign) this.addBuildingSign(b, acc, cx, cz, w, d);
  }

  private addWindows(b: Building, acc: ChunkAcc, w: number, d: number, cx: number, cz: number): void {
    const warm = [this.color('#ffd27a'), this.color('#ffe9a8'), this.color('#ffc15e')];
    const pink = this.color('#ff6ad5');
    const cyan = this.color('#6af0ff');
    const dark = new THREE.Color(0.02, 0.03, 0.05);
    const litChance = b.zone === 'downtown' ? 0.6 : 0.42;
    const faces: { nx: number; nz: number; len: number; ox: number; oz: number }[] = [
      { nx: 0, nz: 1, len: w, ox: cx, oz: cz + d / 2 },
      { nx: 0, nz: -1, len: w, ox: cx, oz: cz - d / 2 },
      { nx: 1, nz: 0, len: d, ox: cx + w / 2, oz: cz },
      { nx: -1, nz: 0, len: d, ox: cx - w / 2, oz: cz },
    ];
    const WW = 1.5;
    const WH = 1.9;
    faces.forEach((f, fi) => {
      const cols = Math.floor((f.len - 1.4) / 2.8);
      if (cols < 1) return;
      const spacing = f.len / cols;
      // tangent along the face (perpendicular to the normal in the ground plane)
      const tx = -f.nz;
      const tz = f.nx;
      for (let i = 0; i < cols; i++) {
        const u = (i + 0.5) * spacing - f.len / 2;
        for (let y = 4; y + WH < b.height - 0.9; y += 3.4) {
          const h = hash3(b.id, fi, i * 53 + Math.round(y));
          const lit = h < litChance;
          const col = lit ? (h < litChance * 0.12 ? pink : h < litChance * 0.26 ? cyan : warm[Math.floor(h * 997) % 3]!) : dark;
          const px = f.ox + tx * u + f.nx * 0.05;
          const pz = f.oz + tz * u + f.nz * 0.05;
          const hx = (tx * WW) / 2;
          const hz = (tz * WW) / 2;
          acc.windows.quad(
            [px - hx, y, pz - hz],
            [px + hx, y, pz + hz],
            [px + hx, y + WH, pz + hz],
            [px - hx, y + WH, pz - hz],
            [f.nx, 0, f.nz],
            col,
          );
        }
      }
    });
  }

  private nearestRoadDir(cx: number, cz: number): { nx: number; nz: number } {
    let best = Infinity;
    let dx = 0;
    let dz = 1;
    for (const r of this.world.roads) {
      const px = THREE.MathUtils.clamp(cx, Math.min(r.a.x, r.b.x), Math.max(r.a.x, r.b.x));
      const pz = THREE.MathUtils.clamp(cz, Math.min(r.a.z, r.b.z), Math.max(r.a.z, r.b.z));
      const dist = Math.hypot(px - cx, pz - cz);
      if (dist < best) {
        best = dist;
        dx = px - cx;
        dz = pz - cz;
      }
    }
    return Math.abs(dx) > Math.abs(dz) ? { nx: Math.sign(dx), nz: 0 } : { nx: 0, nz: Math.sign(dz) || 1 };
  }

  private addBuildingSign(b: Building, acc: ChunkAcc, cx: number, cz: number, w: number, d: number): void {
    const { nx, nz } = this.nearestRoadDir(cx, cz);
    const faceLen = nx === 0 ? w : d;
    if (faceLen < 4) return;
    const width = Math.min(7.5, faceLen * 0.82);
    const height = width / 4;
    const y0 = Math.max(3.4, Math.min(b.height - height - 1.2, 7));
    const faceX = cx + nx * (nx !== 0 ? w / 2 + 0.25 : 0);
    const faceZ = cz + nz * (nz !== 0 ? d / 2 + 0.25 : 0);
    this.pushSign(acc, this.atlas.cell(b.sign!), faceX, faceZ, nx, nz, width, y0, height);
  }

  /** Vertical sign quad centred at (x, z) facing the outward ground normal (nx, nz); text reads correctly from outside. */
  private pushSign(acc: ChunkAcc, uv: SignUv, x: number, z: number, nx: number, nz: number, width: number, y0: number, height: number): void {
    // Viewer's right-hand direction when looking at the face from outside.
    const hx = (nz * width) / 2;
    const hz = (-nx * width) / 2;
    const corners: [number[], number, number][] = [
      [[x - hx, y0, z - hz], uv.u0, uv.v0],
      [[x + hx, y0, z + hz], uv.u1, uv.v0],
      [[x + hx, y0 + height, z + hz], uv.u1, uv.v1],
      [[x - hx, y0 + height, z - hz], uv.u0, uv.v1],
    ];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const [p, u, v] = corners[i]!;
      acc.signPos.push(p[0]!, p[1]!, p[2]!);
      acc.signUv.push(u, v);
    }
  }

  private addLandmark(pos: Vec2, radius: number, name: string, zone: ZoneKind): void {
    const acc = this.chunkIndexOf(pos.x, pos.z);
    const r = Math.min(radius * 0.7, 14);
    const plaza = new THREE.Color(ZONE_GROUND[zone]).multiplyScalar(1.5);
    acc.solid.box(pos.x, Y_DISTRICT, pos.z, r * 2, 0.16, r * 2, plaza, 0.9);
    acc.solid.cylinder(pos.x, 0.2, pos.z, 0.5, 0.35, 9, 6, this.color('#c9c4e0'));
    const uv = this.atlas.cell(name);
    const sw = 12;
    this.pushSign(acc, uv, pos.x, pos.z + 0.4, 0, 1, sw, 9.5, sw / 4);
    this.pushSign(acc, uv, pos.x, pos.z - 0.4, 0, -1, sw, 9.5, sw / 4);
  }

  /** Low-poly hills ring outside the playable bounds, on the sides that are not sea. */
  private addBackdrop(): void {
    const b = this.world.bounds;
    const batch = new GeometryBatch();
    const rnd = hashRng(this.world.seed ^ 0x5bd1e995);
    const colors = ['#2a3a5a', '#33305a', '#2c4660'].map((h) => new THREE.Color(h));
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    const rx = (b.maxX - b.minX) / 2;
    const rz = (b.maxZ - b.minZ) / 2;
    const count = 46;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rnd() * 0.1;
      const dist = 1.15 + rnd() * 0.25;
      const x = cx + Math.cos(a) * rx * dist * 1.25;
      const z = cz + Math.sin(a) * rz * dist * 1.25;
      if (this.world.water.some((w) => x > w.minX - 30 && x < w.maxX + 30 && z > w.minZ - 30 && z < w.maxZ + 30)) continue;
      const rad = 70 + rnd() * 90;
      batch.cylinder(x, -1, z, rad, rad * 0.08, 40 + rnd() * 70, 7, colors[i % colors.length]!);
    }
    if (batch.vertexCount === 0) return;
    const geo = batch.build();
    this.geometries.push(geo);
    const mesh = new THREE.Mesh(geo, this.solidMat);
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  private finish(): void {
    for (const a of this.acc.values()) {
      const g = new THREE.Group();
      const solid = a.solid.build();
      this.geometries.push(solid);
      g.add(new THREE.Mesh(solid, this.solidMat));
      if (a.windows.vertexCount > 0) {
        const wg = a.windows.build();
        this.geometries.push(wg);
        g.add(new THREE.Mesh(wg, this.windowMat));
      }
      if (a.signPos.length > 0) {
        const sg = new THREE.BufferGeometry();
        sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(a.signPos), 3));
        sg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(a.signUv), 2));
        sg.computeBoundingSphere();
        this.geometries.push(sg);
        g.add(new THREE.Mesh(sg, this.signMat));
      }
      const cx = this.originX + (a.cx + 0.5) * CHUNK;
      const cz = this.originZ + (a.cz + 0.5) * CHUNK;
      this.group.add(g);
      this.chunks.push({ group: g, center: new THREE.Vector3(cx, 0, cz) });
    }
    this.acc.clear();
  }
}

/** Small deterministic PRNG for decoration (separate from the sim's RNG so rendering never affects gameplay). */
export function hashRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3(a: number, b: number, c: number): number {
  let h = Math.imul(a + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c + 0x165667b1, 0x27d4eb2f);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return ((h >>> 0) % 100000) / 100000;
}
