import * as THREE from 'three';
import type { PropKind } from '../core/events';
import type { SimState, WorldMap } from '../sim/types';
import { GeometryBatch } from './geometryBatch';
import { hashRng } from './cityBuilder';
import type { DayEnv } from './sky';

const KINDS: PropKind[] = ['hydrant', 'mailbox', 'bench', 'fruit_stand', 'cone', 'trash_can', 'lamp'];
const CAPACITY = 700;
const GLOW_CAPACITY = 500;
const SMASH_VISIBLE_SECONDS = 6;

function c(hex: string): THREE.Color {
  return new THREE.Color(hex);
}

/** Builds the low-poly model for one prop kind (units: metres, origin at the base centre). */
function propGeometry(kind: PropKind): THREE.BufferGeometry {
  const b = new GeometryBatch();
  switch (kind) {
    case 'hydrant':
      b.cylinder(0, 0, 0, 0.24, 0.2, 0.7, 7, c('#d6322e'));
      b.cylinder(0, 0.7, 0, 0.27, 0.27, 0.1, 7, c('#a82420'));
      b.box(0.26, 0.38, 0, 0.18, 0.16, 0.16, c('#e7e2d0'));
      b.box(-0.26, 0.38, 0, 0.18, 0.16, 0.16, c('#e7e2d0'));
      break;
    case 'mailbox':
      b.box(0, 0, 0, 0.14, 0.9, 0.14, c('#4c4a5e'));
      b.box(0, 0.9, 0, 0.55, 0.5, 0.42, c('#2f6fd0'), 0.8);
      b.box(0, 1.38, 0, 0.5, 0.1, 0.38, c('#265bb0'));
      break;
    case 'bench':
      b.box(0, 0.4, 0, 1.7, 0.1, 0.5, c('#9a6a40'));
      b.box(0, 0.65, -0.22, 1.7, 0.45, 0.08, c('#8a5a34'));
      b.box(-0.7, 0, 0, 0.1, 0.4, 0.45, c('#3c3a4c'));
      b.box(0.7, 0, 0, 0.1, 0.4, 0.45, c('#3c3a4c'));
      break;
    case 'fruit_stand': {
      b.box(0, 0, 0, 2.2, 0.9, 1.1, c('#8a5a34'));
      const colors = ['#e84a3c', '#ffb02e', '#6cc04a', '#ffd84a'];
      for (let i = 0; i < 4; i++) b.box(-0.8 + i * 0.53, 0.9, 0, 0.4, 0.22, 0.8, c(colors[i]!), 0.9);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * 1.05, 0, sz * 0.5, 0.08, 2.3, 0.08, c('#d9d2c0'));
      for (let i = 0; i < 6; i++) b.box(-0.92 + i * 0.37, 2.2, 0, 0.37, 0.07, 1.4, c(i % 2 ? '#ff3d8a' : '#ffffff'), 1);
      break;
    }
    case 'cone':
      b.box(0, 0, 0, 0.55, 0.05, 0.55, c('#f0883a'));
      b.cylinder(0, 0.05, 0, 0.24, 0.05, 0.7, 7, c('#ff7a1f'));
      b.cylinder(0, 0.3, 0, 0.17, 0.14, 0.1, 7, c('#f4f4f4'), false);
      break;
    case 'trash_can':
      b.cylinder(0, 0, 0, 0.36, 0.4, 0.85, 8, c('#4e6a5e'));
      b.cylinder(0, 0.85, 0, 0.44, 0.4, 0.1, 8, c('#3a5248'));
      break;
    case 'lamp':
      b.cylinder(0, 0, 0, 0.16, 0.1, 6.2, 6, c('#59586e'));
      b.box(0.5, 6.1, 0, 1.2, 0.1, 0.12, c('#59586e'));
      b.box(1.05, 5.95, 0, 0.55, 0.22, 0.4, c('#ffe9a8'), 1, false);
      break;
  }
  return b.build();
}

function palmGeometry(): THREE.BufferGeometry {
  const b = new GeometryBatch();
  const trunk = c('#8b6a4a');
  const leaf = [c('#2f9a5a'), c('#3fb86a'), c('#26804c')];
  let x = 0;
  for (let i = 0; i < 5; i++) {
    b.cylinder(x, i * 1.5, 0, 0.3 - i * 0.03, 0.27 - i * 0.03, 1.5, 6, trunk, false);
    x += 0.12;
  }
  const crownY = 7.5;
  const fronds = 8;
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const px = -dz;
    const pz = dx;
    const col = leaf[i % 3]!;
    const base = [x, crownY, 0];
    const mid1 = [x + dx * 1.6 + px * 0.65, crownY + 0.55, dz * 1.6 + pz * 0.65];
    const mid2 = [x + dx * 1.6 - px * 0.65, crownY + 0.55, dz * 1.6 - pz * 0.65];
    const tip = [x + dx * 3.4, crownY - 0.7, dz * 3.4];
    b.tri(base, mid1, tip, col);
    b.tri(base, tip, mid2, col);
    b.tri(base, tip, mid1, col);
    b.tri(base, mid2, tip, col);
  }
  b.cylinder(x, crownY - 0.25, 0, 0.35, 0.25, 0.45, 6, c('#5e4630'));
  return b.build();
}

function glowTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,230,160,1)');
  grad.addColorStop(0.25, 'rgba(255,200,110,0.55)');
  grad.addColorStop(1, 'rgba(255,170,80,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface SmashState {
  t0: number;
}

/**
 * Street props (instanced per kind), decorative palm trees and street-lamp glow.
 * Smashed props tumble with a short arc, then vanish.
 */
export class Props {
  readonly group = new THREE.Group();

  private readonly meshes = new Map<PropKind, THREE.InstancedMesh>();
  private readonly palms: THREE.InstancedMesh;
  private readonly glow: THREE.InstancedMesh;
  private readonly smashed = new Map<number, SmashState>();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly glowTex = glowTexture();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly yAxis = new THREE.Vector3(0, 1, 0);

  constructor(world: WorldMap) {
    const solid = new THREE.MeshLambertMaterial({ vertexColors: true });
    const palmMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const glowMat = new THREE.MeshBasicMaterial({
      map: this.glowTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0,
    });
    this.materials.push(solid, palmMat, glowMat);

    for (const kind of KINDS) {
      const geo = propGeometry(kind);
      this.geometries.push(geo);
      const mesh = new THREE.InstancedMesh(geo, solid, CAPACITY);
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.meshes.set(kind, mesh);
      this.group.add(mesh);
    }

    const palmGeo = palmGeometry();
    this.geometries.push(palmGeo);
    const spots = this.palmSpots(world);
    this.palms = new THREE.InstancedMesh(palmGeo, palmMat, Math.max(1, spots.length));
    spots.forEach((sp, i) => {
      this.p.set(sp.x, 0, sp.z);
      this.q.setFromAxisAngle(this.yAxis, sp.rot);
      this.s.setScalar(sp.scale);
      this.m.compose(this.p, this.q, this.s);
      this.palms.setMatrixAt(i, this.m);
    });
    this.palms.count = spots.length;
    this.palms.instanceMatrix.needsUpdate = true;
    this.palms.frustumCulled = false;
    this.group.add(this.palms);

    const quad = new THREE.PlaneGeometry(5, 5);
    quad.translate(0.95, 5.95, 0);
    this.geometries.push(quad);
    this.glow = new THREE.InstancedMesh(quad, glowMat, GLOW_CAPACITY);
    this.glow.count = 0;
    this.glow.frustumCulled = false;
    this.glow.renderOrder = 5;
    this.group.add(this.glow);
  }

  /** Palm positions along sidewalks, avoiding buildings and crossings. Deterministic per world seed. */
  private palmSpots(world: WorldMap): { x: number; z: number; rot: number; scale: number }[] {
    const rnd = hashRng(world.seed ^ 0xa11ce);
    const out: { x: number; z: number; rot: number; scale: number }[] = [];
    const blocked = (x: number, z: number): boolean => {
      for (const bd of world.buildings) {
        if (x > bd.rect.minX - 1.5 && x < bd.rect.maxX + 1.5 && z > bd.rect.minZ - 1.5 && z < bd.rect.maxZ + 1.5) return true;
      }
      for (const r of world.roads) {
        const hw = r.width / 2 + 0.5;
        if (x > Math.min(r.a.x, r.b.x) - hw && x < Math.max(r.a.x, r.b.x) + hw && z > Math.min(r.a.z, r.b.z) - hw && z < Math.max(r.a.z, r.b.z) + hw) {
          return true;
        }
      }
      return world.water.some((w) => x > w.minX && x < w.maxX && z > w.minZ && z < w.maxZ);
    };
    for (const r of world.roads) {
      const lo = r.axis === 'x' ? Math.min(r.a.x, r.b.x) : Math.min(r.a.z, r.b.z);
      const hi = r.axis === 'x' ? Math.max(r.a.x, r.b.x) : Math.max(r.a.z, r.b.z);
      const side = r.width / 2 + 2.4;
      for (let t = lo + 10; t < hi - 10; t += 15 + rnd() * 9) {
        for (const s of [-1, 1]) {
          if (rnd() < 0.45) continue;
          const x = r.axis === 'x' ? t : r.a.x + s * side;
          const z = r.axis === 'x' ? r.a.z + s * side : t;
          if (out.length < 520 && !blocked(x, z)) {
            out.push({ x, z, rot: rnd() * Math.PI * 2, scale: 0.8 + rnd() * 0.5 });
          }
        }
      }
    }
    return out;
  }

  /** Re-pose every prop instance from the sim state and fade lamp glow with the night factor. */
  update(state: SimState, now: number, cam: THREE.Camera, env: DayEnv, drawDistance: number): void {
    const counts = new Map<PropKind, number>();
    for (const k of KINDS) counts.set(k, 0);
    let glowCount = 0;
    const cx = cam.position.x;
    const cz = cam.position.z;
    const limit2 = drawDistance * drawDistance;
    const glowOn = env.night > 0.2;

    for (const prop of state.props) {
      let sm = this.smashed.get(prop.id);
      if (prop.smashed && !sm) this.smashed.set(prop.id, (sm = { t0: now }));
      const dx = prop.pos.x - cx;
      const dz = prop.pos.z - cz;
      if (dx * dx + dz * dz > limit2) continue;
      const mesh = this.meshes.get(prop.kind)!;
      const n = counts.get(prop.kind)!;
      if (n >= CAPACITY) continue;

      let y = 0;
      let yaw = 0;
      let tumble = 0;
      let scale = 1;
      if (sm) {
        const el = now - sm.t0;
        if (el > SMASH_VISIBLE_SECONDS) continue;
        y = Math.max(0, 4.2 * Math.min(el, 1) - 4.9 * Math.min(el, 1) ** 2);
        yaw = prop.spin * Math.min(el, 1.2);
        tumble = Math.min(el * 3, 1.4);
        scale = el > SMASH_VISIBLE_SECONDS - 1 ? SMASH_VISIBLE_SECONDS - el : 1;
      }
      this.p.set(prop.pos.x, y, prop.pos.z);
      this.e.set(0, yaw, tumble);
      this.q.setFromEuler(this.e);
      this.s.setScalar(scale);
      this.m.compose(this.p, this.q, this.s);
      mesh.setMatrixAt(n, this.m);
      counts.set(prop.kind, n + 1);

      if (glowOn && prop.kind === 'lamp' && !prop.smashed && glowCount < GLOW_CAPACITY) {
        this.e.set(0, Math.atan2(cx - prop.pos.x, cz - prop.pos.z), 0);
        this.q.setFromEuler(this.e);
        this.m.compose(this.p, this.q, this.one);
        this.glow.setMatrixAt(glowCount++, this.m);
      }
    }
    for (const [kind, mesh] of this.meshes) {
      mesh.count = counts.get(kind)!;
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.glow.count = glowCount;
    this.glow.instanceMatrix.needsUpdate = true;
    (this.glow.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp((env.night - 0.2) * 1.4, 0, 0.9);
    this.palms.visible = drawDistance > 160;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.glowTex.dispose();
    for (const mesh of this.meshes.values()) mesh.dispose();
    this.palms.dispose();
    this.glow.dispose();
  }
}
