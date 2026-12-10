import * as THREE from 'three';
import type { SimState, Vehicle, VehicleModel } from '../sim/types';
import { GeometryBatch } from './geometryBatch';
import { PoseBuffer, type Pose } from './interp';
import { forwardSpeed } from './kinematics';
import type { DayEnv } from './sky';

type Kind = VehicleModel['kind'];
const KINDS: Kind[] = ['compact', 'sedan', 'muscle', 'van', 'police', 'taxi'];

/** Canonical model size; instances scale to the real VehicleModel length and width. */
const BASE_LEN = 4.4;
const BASE_W = 1.9;
const WHEEL_R = 0.38;
const KIND_CAPACITY = 160;
const MAX_VEHICLES = 200;

const WHITE = new THREE.Color(1, 1, 1);
const DARK = new THREE.Color('#15151d');
const GLASS = new THREE.Color('#1c2c44');

interface CarOptions {
  len: number;
  bodyH: number;
  cabinX0: number;
  cabinX1: number;
  cabinH: number;
}

/** Splits a car into a paint mesh (white, tinted per instance) and a trim mesh (fixed colours). */
function buildCar(o: CarOptions, extra?: (paint: GeometryBatch, trim: GeometryBatch, o: CarOptions) => void) {
  const paint = new GeometryBatch();
  const trim = new GeometryBatch();
  const y0 = 0.32;
  const cx = (o.cabinX0 + o.cabinX1) / 2;
  const cl = o.cabinX1 - o.cabinX0;
  trim.box(0, 0.18, 0, o.len * 0.92, 0.22, BASE_W - 0.25, DARK, 1);
  paint.box(0, y0, 0, o.len, o.bodyH, BASE_W, WHITE, 0.78);
  trim.box(cx, y0 + o.bodyH, 0, cl, o.cabinH, BASE_W - 0.22, GLASS, 1);
  paint.box(cx, y0 + o.bodyH + o.cabinH, 0, cl + 0.06, 0.1, BASE_W - 0.1, WHITE, 1);
  for (const x of [o.cabinX0, o.cabinX1]) for (const z of [-1, 1]) paint.box(x, y0 + o.bodyH, z * (BASE_W / 2 - 0.12), 0.14, o.cabinH, 0.12, WHITE, 1);
  trim.box(o.len / 2 + 0.06, 0.28, 0, 0.2, 0.38, BASE_W - 0.12, DARK, 1);
  trim.box(-o.len / 2 - 0.06, 0.28, 0, 0.2, 0.38, BASE_W - 0.12, DARK, 1);
  extra?.(paint, trim, o);
  return { paint: paint.build(), trim: trim.build() };
}

function buildVan() {
  const paint = new GeometryBatch();
  const trim = new GeometryBatch();
  const len = 4.4;
  paint.box(0, 0.32, 0, len, 1.7, BASE_W, WHITE, 0.78);
  trim.box(0, 0.18, 0, len * 0.92, 0.22, BASE_W - 0.25, DARK, 1);
  trim.box(len / 2 + 0.01, 1.2, 0, 0.06, 0.62, BASE_W - 0.3, GLASS, 1);
  for (const z of [-1, 1]) trim.box(1.3, 1.2, z * (BASE_W / 2 + 0.01), 1.0, 0.55, 0.05, GLASS, 1);
  trim.box(len / 2 + 0.06, 0.28, 0, 0.2, 0.38, BASE_W - 0.12, DARK, 1);
  trim.box(-len / 2 - 0.06, 0.28, 0, 0.2, 0.38, BASE_W - 0.12, DARK, 1);
  return { paint: paint.build(), trim: trim.build() };
}

function buildKind(kind: Kind) {
  const sedan: CarOptions = { len: BASE_LEN, bodyH: 0.62, cabinX0: -1.35, cabinX1: 0.75, cabinH: 0.52 };
  switch (kind) {
    case 'compact':
      return buildCar({ len: 3.8, bodyH: 0.66, cabinX0: -1.3, cabinX1: 0.95, cabinH: 0.62 });
    case 'muscle':
      return buildCar({ len: BASE_LEN, bodyH: 0.55, cabinX0: -1.1, cabinX1: 0.45, cabinH: 0.42 }, (_p, t) => {
        t.box(0.7, 0.88, 0, 2.4, 0.03, 0.34, new THREE.Color('#f4f4f4'), 1);
        t.box(-2.05, 1.02, 0, 0.35, 0.07, BASE_W - 0.2, DARK, 1);
        for (const z of [-1, 1]) t.box(-2.05, 0.88, z * 0.8, 0.12, 0.16, 0.08, DARK, 1);
      });
    case 'van':
      return buildVan();
    case 'police':
      return buildCar(sedan, (_p, t) => {
        const white = new THREE.Color('#f2f2f6');
        for (const z of [-1, 1]) t.box(-0.1, 0.42, z * (BASE_W / 2 + 0.015), 1.7, 0.5, 0.04, white, 1);
        t.box(-0.3, 1.5, 0, 0.45, 0.1, 1.3, DARK, 1);
      });
    case 'taxi':
      return buildCar(sedan, (_p, t) => {
        t.box(-0.3, 1.5, 0, 0.5, 0.26, 0.9, new THREE.Color('#ffe9a0'), 1);
        for (let i = 0; i < 6; i++) t.box(0.25 - i * 0.28, 0.72, BASE_W / 2 + 0.015, 0.14, 0.14, 0.03, i % 2 ? DARK : WHITE, 1);
      });
    default:
      return buildCar(sedan);
  }
}

function wheelGeometry(): THREE.BufferGeometry {
  const b = new GeometryBatch();
  const tire = new THREE.Color('#14141a');
  const hub = new THREE.Color('#c9c9d8');
  const seg = 10;
  const half = 0.15;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const p = (a: number, z: number) => [Math.cos(a) * WHEEL_R, Math.sin(a) * WHEEL_R, z];
    const am = (a0 + a1) / 2;
    b.quad(p(a0, -half), p(a1, -half), p(a1, half), p(a0, half), [Math.cos(am), Math.sin(am), 0], tire);
    b.tri([0, 0, half], p(a0, half), p(a1, half), i % 2 ? hub : tire.clone().multiplyScalar(1.7));
    b.tri([0, 0, -half], p(a1, -half), p(a0, -half), i % 2 ? hub : tire.clone().multiplyScalar(1.7));
  }
  return b.build();
}

function haloTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.3, 'rgba(255,255,255,0.5)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

function beamTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 64;
  const g = cv.getContext('2d')!;
  const lin = g.createLinearGradient(0, 0, 128, 0);
  lin.addColorStop(0, 'rgba(255,240,190,0.85)');
  lin.addColorStop(1, 'rgba(255,240,190,0)');
  g.fillStyle = lin;
  g.fillRect(0, 0, 128, 64);
  g.globalCompositeOperation = 'destination-in';
  const v = g.createLinearGradient(0, 0, 0, 64);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(0.5, 'rgba(0,0,0,1)');
  v.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = v;
  g.fillRect(0, 0, 128, 64);
  return new THREE.CanvasTexture(cv);
}

interface CarState {
  wheelAngle: number;
  prevForward: number;
  roll: number;
  pitch: number;
  braking: boolean;
  gen: number;
}

/**
 * Renders all vehicles with a fixed number of draw calls: per model kind one tinted paint InstancedMesh and one trim
 * InstancedMesh, plus shared instanced wheels (spin and steer), lamps, headlight pools, police bars and halos.
 * Per-vehicle state (wheel angle, lean) is pooled by vehicle id.
 */
export class VehicleMeshes {
  readonly group = new THREE.Group();
  /** Interpolated pose of every vehicle drawn this frame (read by skid marks, shadows, audio-free effects). */
  readonly poses = new Map<number, Pose>();

  private readonly paint = new Map<Kind, THREE.InstancedMesh>();
  private readonly trim = new Map<Kind, THREE.InstancedMesh>();
  private readonly wheels: THREE.InstancedMesh;
  private readonly lamps: THREE.InstancedMesh;
  private readonly beams: THREE.InstancedMesh;
  private readonly bars: THREE.InstancedMesh;
  private readonly halos: THREE.InstancedMesh;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly states = new Map<number, CarState>();
  private readonly poseBuffer = new PoseBuffer();
  private gen = 0;

  private readonly mb = new THREE.Matrix4();
  private readonly mw = new THREE.Matrix4();
  private readonly mi = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly sc = new THREE.Vector3();
  private readonly ones = new THREE.Vector3(1, 1, 1);
  private readonly q = new THREE.Quaternion();
  private readonly qw = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly color = new THREE.Color();
  private readonly scratchPose: Pose = { x: 0, z: 0, h: 0 };

  constructor() {
    const lambert = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.materials.push(lambert);
    for (const kind of KINDS) {
      const { paint, trim } = buildKind(kind);
      this.geometries.push(paint, trim);
      const pm = new THREE.InstancedMesh(paint, lambert, KIND_CAPACITY);
      const tm = new THREE.InstancedMesh(trim, lambert, KIND_CAPACITY);
      for (const m of [pm, tm]) {
        m.count = 0;
        m.frustumCulled = false;
        this.group.add(m);
      }
      this.paint.set(kind, pm);
      this.trim.set(kind, tm);
    }

    const wheelGeo = wheelGeometry();
    this.geometries.push(wheelGeo);
    this.wheels = new THREE.InstancedMesh(wheelGeo, lambert, MAX_VEHICLES * 4);
    this.wheels.frustumCulled = false;
    this.wheels.count = 0;

    const lampMat = new THREE.MeshBasicMaterial();
    const lampGeo = new THREE.BoxGeometry(0.1, 0.2, 0.42);
    this.geometries.push(lampGeo);
    this.materials.push(lampMat);
    this.lamps = new THREE.InstancedMesh(lampGeo, lampMat, MAX_VEHICLES * 4);
    this.lamps.count = 0;
    this.lamps.frustumCulled = false;

    const beamTex = beamTexture();
    const haloTex = haloTexture();
    this.textures.push(beamTex, haloTex);
    const beamGeo = new THREE.PlaneGeometry(1, 1);
    beamGeo.rotateX(-Math.PI / 2);
    this.geometries.push(beamGeo);
    const beamMat = new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
    this.materials.push(beamMat);
    this.beams = new THREE.InstancedMesh(beamGeo, beamMat, MAX_VEHICLES);
    this.beams.count = 0;
    this.beams.frustumCulled = false;
    this.beams.renderOrder = 3;

    const barGeo = new THREE.BoxGeometry(0.4, 0.16, 0.55);
    const barMat = new THREE.MeshBasicMaterial();
    this.geometries.push(barGeo);
    this.materials.push(barMat);
    this.bars = new THREE.InstancedMesh(barGeo, barMat, 64);
    this.bars.count = 0;
    this.bars.frustumCulled = false;

    const haloGeo = new THREE.PlaneGeometry(1, 1);
    const haloMat = new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.geometries.push(haloGeo);
    this.materials.push(haloMat);
    this.halos = new THREE.InstancedMesh(haloGeo, haloMat, 64);
    this.halos.count = 0;
    this.halos.frustumCulled = false;
    this.halos.renderOrder = 4;

    this.group.add(this.wheels, this.lamps, this.beams, this.bars, this.halos);
  }

  /** Remember the pose of every vehicle just before a sim step (for interpolation). */
  capture(state: SimState): void {
    this.poseBuffer.begin();
    for (const v of state.vehicles) this.poseBuffer.put(v.id, v.pos, v.heading);
    this.poseBuffer.end();
  }

  /** Re-pose all vehicles for this frame. `now` is render time in seconds. */
  update(state: SimState, alpha: number, dt: number, now: number, cam: THREE.Camera, env: DayEnv, drawDistance: number): void {
    this.gen++;
    const counts = new Map<Kind, number>();
    for (const k of KINDS) counts.set(k, 0);
    let nWheels = 0;
    let nLamps = 0;
    let nBeams = 0;
    let nBars = 0;
    let nHalos = 0;
    const limit2 = drawDistance * drawDistance;
    const night = env.night;
    const flash = Math.floor(now * 6) % 2 === 0;
    const headBright = 0.45 + 0.9 * night;

    for (const v of state.vehicles) {
      const pose = this.poseBuffer.sample(v.id, v.pos, v.heading, alpha, this.scratchPose);
      let stored = this.poses.get(v.id);
      if (!stored) this.poses.set(v.id, (stored = { x: 0, z: 0, h: 0 }));
      stored.x = pose.x;
      stored.z = pose.z;
      stored.h = pose.h;

      const dx = pose.x - cam.position.x;
      const dz = pose.z - cam.position.z;
      const s = this.stateOf(v);
      const fs = forwardSpeed(v);
      const accel = dt > 0 ? (fs - s.prevForward) / dt : 0;
      s.prevForward = fs;
      if (dt > 0) s.braking = accel < -3 && fs > 0.5;
      s.wheelAngle -= (fs * dt) / WHEEL_R;
      if (dx * dx + dz * dz > limit2 || !counts.has(v.model.kind)) continue;

      const rollTarget = -THREE.MathUtils.clamp(v.angVel * fs * 0.012, -0.12, 0.12);
      const pitchTarget = v.airY > 0.05 ? THREE.MathUtils.clamp(v.airVelY * 0.05, -0.4, 0.4) : THREE.MathUtils.clamp(accel * 0.0035, -0.05, 0.05);
      const k = Math.min(1, dt * 8);
      s.roll += (rollTarget - s.roll) * k;
      s.pitch += (pitchTarget - s.pitch) * k;

      this.e.set(s.roll, -pose.h, s.pitch, 'YXZ');
      this.q.setFromEuler(this.e);
      this.pos.set(pose.x, v.airY, pose.z);
      this.mb.compose(this.pos, this.q, this.ones);

      const kind = v.model.kind;
      const idx = counts.get(kind)!;
      if (idx >= KIND_CAPACITY) continue;
      counts.set(kind, idx + 1);
      this.sc.set(v.model.length / BASE_LEN, 1, v.model.width / BASE_W);
      this.mi.compose(this.pos, this.q, this.sc);
      const paint = this.paint.get(kind)!;
      const trim = this.trim.get(kind)!;
      paint.setMatrixAt(idx, this.mi);
      trim.setMatrixAt(idx, this.mi);
      this.color.set(v.color).multiplyScalar(1 - 0.5 * Math.min(1, v.damage));
      paint.setColorAt(idx, this.color);
      trim.setColorAt(idx, WHITE);

      // wheels
      const lx = v.model.length * 0.32;
      const lz = v.model.width / 2 - 0.02;
      for (let w = 0; w < 4 && nWheels < MAX_VEHICLES * 4; w++) {
        const front = w < 2;
        const side = w % 2 === 0 ? -1 : 1;
        this.pos.set(front ? lx : -lx, WHEEL_R, side * lz);
        this.e.set(0, front ? -v.steer * 0.5 : 0, s.wheelAngle);
        this.qw.setFromEuler(this.e);
        this.mw.compose(this.pos, this.qw, this.ones);
        this.mw.premultiply(this.mb);
        this.wheels.setMatrixAt(nWheels++, this.mw);
      }

      // lamps: head (front) and tail (rear)
      const lampsOn = v.role !== 'parked' && v.role !== 'abandoned';
      const halfLen = v.model.length / 2;
      const zOff = v.model.width / 2 - 0.35;
      for (let l = 0; l < 4 && nLamps < MAX_VEHICLES * 4; l++) {
        const head = l < 2;
        this.pos.set(head ? halfLen + 0.02 : -halfLen - 0.02, 0.6, (l % 2 === 0 ? -1 : 1) * zOff);
        this.mw.compose(this.pos, this.qw.identity(), this.ones);
        this.mw.premultiply(this.mb);
        this.lamps.setMatrixAt(nLamps, this.mw);
        if (head) this.color.setRGB(1, 0.95, 0.72).multiplyScalar(lampsOn ? headBright : 0.35);
        else this.color.setRGB(1, 0.05, 0.05).multiplyScalar(s.braking ? 1.6 : lampsOn ? 0.55 + 0.4 * night : 0.25);
        this.lamps.setColorAt(nLamps, this.color);
        nLamps++;
      }

      // headlight pool on the road at night
      if (lampsOn && night > 0.25 && nBeams < MAX_VEHICLES) {
        this.pos.set(halfLen + 6.2, 0.31, 0);
        this.sc.set(13, 1, 6.5);
        this.mw.compose(this.pos, this.qw.identity(), this.sc);
        this.mw.premultiply(this.mb);
        this.beams.setMatrixAt(nBeams++, this.mw);
      }

      // police light bar
      if (v.role === 'police' && v.sirenOn && nBars + 2 <= 64) {
        for (const side of [-1, 1]) {
          this.pos.set(-0.3, 1.64, side * 0.33);
          this.sc.set(1, 1, 1);
          this.mw.compose(this.pos, this.qw.identity(), this.sc);
          this.mw.premultiply(this.mb);
          const red = side === -1 ? flash : !flash;
          this.color.set(red ? '#ff2020' : '#2a50ff').multiplyScalar(1.4);
          this.bars.setMatrixAt(nBars, this.mw);
          this.bars.setColorAt(nBars, this.color);
          nBars++;
          // billboarded halo
          const world = this.pos.clone().applyMatrix4(this.mb);
          this.e.set(0, Math.atan2(cam.position.x - world.x, cam.position.z - world.z), 0);
          this.qw.setFromEuler(this.e);
          this.sc.set(3.4, 3.4, 1);
          this.mw.compose(world.setY(world.y + 0.1), this.qw, this.sc);
          this.halos.setMatrixAt(nHalos, this.mw);
          this.halos.setColorAt(nHalos, red ? this.color.set('#ff2a2a') : this.color.set('#3a60ff'));
          nHalos++;
        }
      }
    }

    for (const kind of KINDS) {
      const n = counts.get(kind)!;
      for (const m of [this.paint.get(kind)!, this.trim.get(kind)!]) {
        m.count = n;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }
    this.finish(this.wheels, nWheels);
    this.finish(this.lamps, nLamps);
    this.finish(this.beams, nBeams);
    this.finish(this.bars, nBars);
    this.finish(this.halos, nHalos);
    (this.beams.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp((night - 0.25) * 1.1, 0, 0.8);

    // drop state of vehicles that no longer exist
    if (this.states.size > state.vehicles.length + 8) {
      for (const [id, s] of this.states) {
        if (s.gen !== this.gen) {
          this.states.delete(id);
          this.poses.delete(id);
        }
      }
    }
  }

  private finish(m: THREE.InstancedMesh, count: number): void {
    m.count = count;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  private stateOf(v: Vehicle): CarState {
    let s = this.states.get(v.id);
    if (!s) this.states.set(v.id, (s = { wheelAngle: 0, prevForward: forwardSpeed(v), roll: 0, pitch: 0, braking: false, gen: 0 }));
    s.gen = this.gen;
    return s;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    for (const m of [...this.paint.values(), ...this.trim.values(), this.wheels, this.lamps, this.beams, this.bars, this.halos]) m.dispose();
  }
}
