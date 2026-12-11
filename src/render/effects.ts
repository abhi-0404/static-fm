import * as THREE from 'three';
import type { Vec2, Vehicle } from '../sim/types';
import type { Pose } from './interp';
import { lateralSlip, speedOf } from './kinematics';

const MAX_PARTICLES = 420;
const MAX_SKIDS = 800;
const MAX_BLOBS = 420;
/** Smoke pool size, and the live count above which no new puff is emitted. */
const MAX_SMOKE = 96;
const SMOKE_EMIT_CAP = 72;
/** Cars farther than this from the camera do not smoke (it would be invisible anyway). */
const SMOKE_EMIT_RANGE = 70;
/** Puffs closer than SMOKE_NEAR to the camera are hidden, and fade in up to SMOKE_FULL, so smoke never fills the view. */
const SMOKE_NEAR = 3;
const SMOKE_FULL = 8;
const SMOKE_GROW = 3.4;
const SKID_SPACING = 0.7;
const SKID_SLIP = 3.2;

/** Options for a particle burst. */
export interface BurstOptions {
  count: number;
  speed: number;
  up?: number;
  life: number;
  size: number;
  /** Final size multiplier (sparks and debris shrink). */
  endScale?: number;
  gravity?: number;
  colors: string[];
}

function blobTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(0.6, 'rgba(0,0,0,0.3)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

function smokeTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

/**
 * Cheap visual effects, each a single draw call: soft blob shadows, tyre skid marks, a particle pool
 * (sparks, debris), a separate soft smoke pool (billboards that grow and fade) and the pulsing beacon over
 * the current gig target.
 */
export class Effects {
  readonly group = new THREE.Group();

  private readonly blobs: THREE.InstancedMesh;
  private readonly skids: THREE.InstancedMesh;
  private readonly particles: THREE.InstancedMesh;
  private readonly smoke: THREE.InstancedMesh;
  private readonly smokeAlpha: THREE.InstancedBufferAttribute;
  private readonly beaconPillar: THREE.Mesh;
  private readonly beaconRing: THREE.Mesh;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private blobCount = 0;
  private skidHead = 0;
  private skidCount = 0;
  private readonly lastSkid = new Map<number, Vec2>();
  private readonly smokeTimer = new Map<number, number>();

  // particle pool (struct of arrays)
  private pHead = 0;
  private pActive = 0;
  private readonly pPos = new Float32Array(MAX_PARTICLES * 3);
  private readonly pVel = new Float32Array(MAX_PARTICLES * 3);
  private readonly pLife = new Float32Array(MAX_PARTICLES);
  private readonly pMax = new Float32Array(MAX_PARTICLES);
  private readonly pSize = new Float32Array(MAX_PARTICLES);
  private readonly pEnd = new Float32Array(MAX_PARTICLES);
  private readonly pGrav = new Float32Array(MAX_PARTICLES);
  private readonly pColor = new Float32Array(MAX_PARTICLES * 3);

  // smoke pool (struct of arrays), a ring buffer; hidden or expired puffs cost nothing per frame
  private sHead = 0;
  private sAlive = 0;
  private readonly sPos = new Float32Array(MAX_SMOKE * 3);
  private readonly sVel = new Float32Array(MAX_SMOKE * 3);
  private readonly sLife = new Float32Array(MAX_SMOKE);
  private readonly sMax = new Float32Array(MAX_SMOKE);
  private readonly sSize = new Float32Array(MAX_SMOKE);
  private readonly sAlpha = new Float32Array(MAX_SMOKE);
  private readonly sColor = new Float32Array(MAX_SMOKE * 3);
  private readonly camPos = new THREE.Vector3(0, 1e6, 0);
  private readonly camQuat = new THREE.Quaternion();

  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();

  constructor() {
    const flat = new THREE.PlaneGeometry(1, 1);
    flat.rotateX(-Math.PI / 2);
    this.geometries.push(flat);

    const blobTex = blobTexture();
    this.textures.push(blobTex);
    const blobMat = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false });
    this.blobs = new THREE.InstancedMesh(flat, blobMat, MAX_BLOBS);
    this.blobs.renderOrder = 1;

    const skidMat = new THREE.MeshBasicMaterial({ color: '#05050a', transparent: true, opacity: 0.5, depthWrite: false });
    this.skids = new THREE.InstancedMesh(flat, skidMat, MAX_SKIDS);
    this.skids.renderOrder = 0;
    this.skids.count = 0;

    const cube = new THREE.BoxGeometry(1, 1, 1);
    const partMat = new THREE.MeshBasicMaterial();
    this.geometries.push(cube);
    this.particles = new THREE.InstancedMesh(cube, partMat, MAX_PARTICLES);
    this.particles.count = 0;

    const smokeGeo = new THREE.PlaneGeometry(1, 1);
    this.smokeAlpha = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SMOKE), 1);
    this.smokeAlpha.setUsage(THREE.DynamicDrawUsage);
    smokeGeo.setAttribute('aAlpha', this.smokeAlpha);
    const smokeTex = smokeTexture();
    this.textures.push(smokeTex);
    const smokeMat = new THREE.MeshBasicMaterial({ map: smokeTex, transparent: true, depthWrite: false });
    // Per-instance opacity: the stock material has none, so one attribute is multiplied into the alpha.
    smokeMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aAlpha;\nvarying float vSmokeAlpha;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSmokeAlpha = aAlpha;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vSmokeAlpha;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vSmokeAlpha;');
    };
    this.geometries.push(smokeGeo);
    this.smoke = new THREE.InstancedMesh(smokeGeo, smokeMat, MAX_SMOKE);
    this.smoke.count = 0;
    this.smoke.renderOrder = 4;

    const pillarGeo = new THREE.CylinderGeometry(2.6, 2.6, 90, 20, 1, true);
    pillarGeo.translate(0, 45, 0);
    const ringGeo = new THREE.RingGeometry(4.2, 5.4, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.geometries.push(pillarGeo, ringGeo);
    const beaconMat = new THREE.MeshBasicMaterial({ color: '#19f0ff', transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    const ringMat = new THREE.MeshBasicMaterial({ color: '#ff2bd6', transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    this.materials.push(blobMat, skidMat, partMat, smokeMat, beaconMat, ringMat);
    this.beaconPillar = new THREE.Mesh(pillarGeo, beaconMat);
    this.beaconRing = new THREE.Mesh(ringGeo, ringMat);
    this.beaconPillar.visible = this.beaconRing.visible = false;
    this.beaconPillar.renderOrder = 6;
    this.beaconRing.renderOrder = 6;

    for (const m of [this.blobs, this.skids, this.particles, this.smoke]) m.frustumCulled = false;
    this.group.add(this.skids, this.blobs, this.particles, this.smoke, this.beaconPillar, this.beaconRing);
    this.blobs.count = 0;
  }

  /** Start a frame: blob shadows are re-submitted every frame. */
  beginFrame(): void {
    this.blobCount = 0;
  }

  /** Soft shadow under something at ground position (x, z), size sx by sz, rotated by `heading`. */
  addBlob(x: number, z: number, sx: number, sz: number, heading: number): void {
    if (this.blobCount >= MAX_BLOBS) return;
    this.e.set(0, -heading, 0);
    this.q.setFromEuler(this.e);
    this.p.set(x, 0.31, z);
    this.s.set(sx, 1, sz);
    this.m.compose(this.p, this.q, this.s);
    this.blobs.setMatrixAt(this.blobCount++, this.m);
  }

  /** Skid marks while drifting and smoke while heavily damaged. Call once per vehicle per frame. */
  trackVehicle(v: Vehicle, pose: Pose, dt: number): void {
    if (v.airY > 0.1) {
      this.lastSkid.delete(v.id);
    } else {
      const slip = Math.abs(lateralSlip(v));
      if (slip > SKID_SLIP && speedOf(v) > 4) {
        const last = this.lastSkid.get(v.id);
        if (!last || Math.hypot(pose.x - last.x, pose.z - last.z) > SKID_SPACING) {
          this.dropSkids(v, pose);
          this.lastSkid.set(v.id, { x: pose.x, z: pose.z });
        }
      } else {
        this.lastSkid.delete(v.id);
      }
    }

    if (v.damage > 0.55) {
      const t = (this.smokeTimer.get(v.id) ?? 0) - dt;
      if (t <= 0) {
        const dx = pose.x - this.camPos.x;
        const dz = pose.z - this.camPos.z;
        if (dx * dx + dz * dz < SMOKE_EMIT_RANGE * SMOKE_EMIT_RANGE && this.sAlive < SMOKE_EMIT_CAP) {
          const fx = Math.cos(pose.h);
          const fz = Math.sin(pose.h);
          this.puff(pose.x + fx * v.model.length * 0.35, 1.0, pose.z + fz * v.model.length * 0.35, v.damage);
        }
        this.smokeTimer.set(v.id, 0.17 - v.damage * 0.06);
      } else this.smokeTimer.set(v.id, t);
    }
  }

  /** The camera the smoke fades near and faces. Call once per frame before trackVehicle and update. */
  setCamera(cam: THREE.Camera): void {
    this.camPos.copy(cam.position);
    this.camQuat.copy(cam.quaternion);
  }

  /** One smoke puff: small, soft, grows and fades. Heavier damage is darker and denser. */
  private puff(x: number, y: number, z: number, damage: number): void {
    const k = this.sHead;
    this.sHead = (this.sHead + 1) % MAX_SMOKE;
    this.sAlive = Math.min(MAX_SMOKE, this.sAlive + 1);
    const a = Math.random() * Math.PI * 2;
    const drift = 0.25 + Math.random() * 0.35;
    const i3 = k * 3;
    this.sPos[i3] = x;
    this.sPos[i3 + 1] = y;
    this.sPos[i3 + 2] = z;
    this.sVel[i3] = Math.cos(a) * drift;
    this.sVel[i3 + 1] = 1.1 + Math.random() * 0.8;
    this.sVel[i3 + 2] = Math.sin(a) * drift;
    this.sLife[k] = this.sMax[k] = 1.2 + Math.random() * 0.6;
    this.sSize[k] = 0.55 + Math.random() * 0.3;
    const heavy = damage > 0.85;
    this.sAlpha[k] = heavy ? 0.75 : 0.5;
    this.c.set(heavy ? (Math.random() < 0.5 ? '#26262c' : '#33333b') : Math.random() < 0.5 ? '#7a7a86' : '#8e8e9a');
    this.sColor[i3] = this.c.r;
    this.sColor[i3 + 1] = this.c.g;
    this.sColor[i3 + 2] = this.c.b;
  }

  private dropSkids(v: Vehicle, pose: Pose): void {
    const fx = Math.cos(pose.h);
    const fz = Math.sin(pose.h);
    const rx = -fz;
    const rz = fx;
    const back = -v.model.length * 0.32;
    for (const side of [-1, 1]) {
      const x = pose.x + fx * back + rx * side * (v.model.width / 2 - 0.2);
      const z = pose.z + fz * back + rz * side * (v.model.width / 2 - 0.2);
      this.e.set(0, -Math.atan2(v.vel.z, v.vel.x), 0);
      this.q.setFromEuler(this.e);
      this.p.set(x, 0.3, z);
      this.s.set(1.1, 1, 0.32);
      this.m.compose(this.p, this.q, this.s);
      this.skids.setMatrixAt(this.skidHead, this.m);
      this.skidHead = (this.skidHead + 1) % MAX_SKIDS;
      this.skidCount = Math.min(MAX_SKIDS, this.skidCount + 1);
    }
    this.skids.count = this.skidCount;
    this.skids.instanceMatrix.needsUpdate = true;
  }

  /** Spawn a burst of particles at (x, y, z). */
  burst(x: number, y: number, z: number, o: BurstOptions): void {
    for (let i = 0; i < o.count; i++) {
      const k = this.pHead;
      this.pHead = (this.pHead + 1) % MAX_PARTICLES;
      this.pActive = Math.min(MAX_PARTICLES, this.pActive + 1);
      const a = Math.random() * Math.PI * 2;
      const sp = o.speed * (0.4 + Math.random() * 0.6);
      this.pPos.set([x, y, z], k * 3);
      this.pVel.set([Math.cos(a) * sp, (o.up ?? o.speed * 0.6) * (0.5 + Math.random() * 0.7), Math.sin(a) * sp], k * 3);
      this.pLife[k] = this.pMax[k] = o.life * (0.7 + Math.random() * 0.6);
      this.pSize[k] = o.size * (0.7 + Math.random() * 0.6);
      this.pEnd[k] = o.endScale ?? 0.2;
      this.pGrav[k] = o.gravity ?? 9;
      this.c.set(o.colors[Math.floor(Math.random() * o.colors.length)]!);
      this.pColor.set([this.c.r, this.c.g, this.c.b], k * 3);
    }
  }

  /** Move the gig target beacon, or hide it with null. */
  setBeacon(pos: Vec2 | null): void {
    this.beaconPillar.visible = this.beaconRing.visible = pos !== null;
    if (pos) {
      this.beaconPillar.position.set(pos.x, 0.3, pos.z);
      this.beaconRing.position.set(pos.x, 0.4, pos.z);
    }
  }

  /** Advance particles and animate the beacon; `now` is render time in seconds. */
  update(dt: number, now: number): void {
    this.blobs.count = this.blobCount;
    this.blobs.instanceMatrix.needsUpdate = true;

    let live = 0;
    for (let k = 0; k < MAX_PARTICLES && this.pActive > 0; k++) {
      if (this.pLife[k]! <= 0) continue;
      this.pLife[k]! -= dt;
      const i3 = k * 3;
      this.pVel[i3 + 1]! -= this.pGrav[k]! * dt;
      this.pPos[i3]! += this.pVel[i3]! * dt;
      this.pPos[i3 + 1]! += this.pVel[i3 + 1]! * dt;
      this.pPos[i3 + 2]! += this.pVel[i3 + 2]! * dt;
      if (this.pPos[i3 + 1]! < 0.1 && this.pGrav[k]! > 0) {
        this.pPos[i3 + 1] = 0.1;
        this.pVel[i3 + 1] = Math.abs(this.pVel[i3 + 1]!) * 0.3;
      }
      if (this.pLife[k]! <= 0) continue;
      const t = 1 - this.pLife[k]! / this.pMax[k]!;
      const size = this.pSize[k]! * (1 + (this.pEnd[k]! - 1) * t);
      this.p.set(this.pPos[i3]!, this.pPos[i3 + 1]!, this.pPos[i3 + 2]!);
      this.s.setScalar(size);
      this.m.compose(this.p, this.q.identity(), this.s);
      this.particles.setMatrixAt(live, this.m);
      this.c.setRGB(this.pColor[i3]!, this.pColor[i3 + 1]!, this.pColor[i3 + 2]!);
      this.particles.setColorAt(live, this.c);
      live++;
    }
    this.pActive = live;
    this.particles.count = live;
    this.particles.instanceMatrix.needsUpdate = true;
    if (this.particles.instanceColor) this.particles.instanceColor.needsUpdate = true;

    this.updateSmoke(dt);

    if (this.beaconPillar.visible) {
      const pulse = 0.5 + 0.5 * Math.sin(now * 3);
      (this.beaconPillar.material as THREE.MeshBasicMaterial).opacity = 0.18 + 0.14 * pulse;
      this.beaconRing.scale.setScalar(1 + 0.25 * ((now * 0.8) % 1));
      (this.beaconRing.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - ((now * 0.8) % 1));
    }
  }

  private updateSmoke(dt: number): void {
    let alive = 0;
    let shown = 0;
    for (let k = 0; k < MAX_SMOKE && this.sAlive > 0; k++) {
      if (this.sLife[k]! <= 0) continue;
      this.sLife[k]! -= dt;
      if (this.sLife[k]! <= 0) continue;
      alive++;
      const i3 = k * 3;
      const drag = Math.max(0, 1 - dt * 0.9);
      this.sVel[i3]! *= drag;
      this.sVel[i3 + 2]! *= drag;
      this.sPos[i3]! += this.sVel[i3]! * dt;
      this.sPos[i3 + 1]! += this.sVel[i3 + 1]! * dt;
      this.sPos[i3 + 2]! += this.sVel[i3 + 2]! * dt;
      const dx = this.sPos[i3]! - this.camPos.x;
      const dy = this.sPos[i3 + 1]! - this.camPos.y;
      const dz = this.sPos[i3 + 2]! - this.camPos.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d <= SMOKE_NEAR) continue; // too close: it would fill the view
      const near = Math.min(1, (d - SMOKE_NEAR) / (SMOKE_FULL - SMOKE_NEAR));
      const t = 1 - this.sLife[k]! / this.sMax[k]!;
      const size = this.sSize[k]! * (1 + (SMOKE_GROW - 1) * t);
      // quick fade-in, then linear fade to nothing over the rest of the life
      const alpha = this.sAlpha[k]! * Math.min(1, t * 8) * (1 - t) * near;
      this.p.set(this.sPos[i3]!, this.sPos[i3 + 1]!, this.sPos[i3 + 2]!);
      this.s.set(size, size, 1);
      this.m.compose(this.p, this.camQuat, this.s);
      this.smoke.setMatrixAt(shown, this.m);
      this.c.setRGB(this.sColor[i3]!, this.sColor[i3 + 1]!, this.sColor[i3 + 2]!);
      this.smoke.setColorAt(shown, this.c);
      this.smokeAlpha.setX(shown, alpha);
      shown++;
    }
    this.sAlive = alive;
    this.smoke.count = shown;
    this.smoke.instanceMatrix.needsUpdate = true;
    if (this.smoke.instanceColor) this.smoke.instanceColor.needsUpdate = true;
    this.smokeAlpha.needsUpdate = true;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.blobs.dispose();
    this.skids.dispose();
    this.particles.dispose();
    this.smoke.dispose();
  }
}
