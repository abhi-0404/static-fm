import * as THREE from 'three';
import type { SimState } from '../sim/types';
import { PoseBuffer, type Pose } from './interp';

const MAX_PEDS = 300;
const SKIN = ['#f1c9a5', '#d9a57a', '#a8724a', '#7a4e32', '#f6d8bd'].map((h) => new THREE.Color(h));
const DARK_PANTS = new THREE.Color('#262636');
const PLAYER_COLOR = new THREE.Color('#ff2bd6');
const PLAYER_ACCENT = new THREE.Color('#19f0ff');

/** The sim's id space for pedestrians is separate from vehicles, so the player gets a reserved key. */
const PLAYER_KEY = -1;

/**
 * Capsule pedestrians and the on-foot player: bodies, heads and swinging legs are three InstancedMeshes in total.
 * Walk cycle is procedural from the pedestrian's speed.
 */
export class People {
  readonly group = new THREE.Group();
  /** Interpolated pose of the on-foot player (null while driving). */
  playerPose: Pose | null = null;

  private readonly bodies: THREE.InstancedMesh;
  private readonly heads: THREE.InstancedMesh;
  private readonly legs: THREE.InstancedMesh;
  private readonly poseBuffer = new PoseBuffer();
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly col = new THREE.Color();
  private readonly pose: Pose = { x: 0, z: 0, h: 0 };
  private readonly shift = new THREE.Matrix4();
  private lastX: number | undefined;
  private lastZ: number | undefined;
  private walkSpeed = 0;

  constructor() {
    const bodyGeo = new THREE.CapsuleGeometry(0.24, 0.62, 3, 7);
    bodyGeo.translate(0, 0.95, 0);
    const headGeo = new THREE.SphereGeometry(0.18, 7, 5);
    const legGeo = new THREE.BoxGeometry(0.13, 0.6, 0.15);
    legGeo.translate(0, -0.3, 0);
    this.geometries.push(bodyGeo, headGeo, legGeo);
    const mat = new THREE.MeshLambertMaterial({ flatShading: true });
    this.materials.push(mat);

    const make = (geo: THREE.BufferGeometry): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geo, mat, geo === legGeo ? (MAX_PEDS + 1) * 2 : MAX_PEDS + 1);
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    this.bodies = make(bodyGeo);
    this.heads = make(headGeo);
    this.legs = make(legGeo);
  }

  /** Remember positions just before a sim step so rendering can interpolate. */
  capture(state: SimState): void {
    this.poseBuffer.begin();
    for (const p of state.peds) this.poseBuffer.put(p.id, p.pos, p.heading);
    this.poseBuffer.put(PLAYER_KEY, state.player.pos, state.player.heading);
    this.poseBuffer.end();
  }

  /** Re-pose pedestrians (and the player when on foot). */
  update(state: SimState, alpha: number, dt: number, now: number, cam: THREE.Camera, drawDistance: number, maxPeds: number): void {
    let n = 0;
    let nLegs = 0;
    const limit2 = drawDistance * drawDistance;

    for (const ped of state.peds) {
      if (n >= maxPeds) break;
      const pose = this.poseBuffer.sample(ped.id, ped.pos, ped.heading, alpha, this.pose);
      const dx = pose.x - cam.position.x;
      const dz = pose.z - cam.position.z;
      if (dx * dx + dz * dz > limit2) continue;
      this.col.set(ped.color);
      const speed = ped.speed;
      this.place(n, nLegs, pose, speed, ped.panic, now + ped.id * 1.7, this.col, SKIN[ped.id % SKIN.length]!, DARK_PANTS);
      n++;
      nLegs += 2;
    }

    this.playerPose = null;
    if (state.player.mode === 'foot') {
      const pose = this.poseBuffer.sample(PLAYER_KEY, state.player.pos, state.player.heading, alpha, this.pose);
      this.playerPose = { x: pose.x, z: pose.z, h: pose.h };
      const moved = dt > 0 && this.lastX !== undefined ? Math.hypot(pose.x - this.lastX, pose.z - this.lastZ!) / dt : 0;
      this.walkSpeed += (Math.min(moved, 8) - this.walkSpeed) * Math.min(1, dt * 10);
      this.lastX = pose.x;
      this.lastZ = pose.z;
      this.place(n, nLegs, pose, this.walkSpeed, 0, now, PLAYER_COLOR, SKIN[1]!, PLAYER_ACCENT);
      n++;
      nLegs += 2;
    }
    if (!this.playerPose) this.lastX = undefined;

    for (const [mesh, count] of [[this.bodies, n], [this.heads, n], [this.legs, nLegs]] as const) {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private place(i: number, legIndex: number, pose: Pose, speed: number, panic: number, phaseTime: number, bodyColor: THREE.Color, skin: THREE.Color, pants: THREE.Color): void {
    const walking = speed > 0.25;
    const phase = phaseTime * (walking ? 2.2 + speed * 1.6 : 0) * (panic > 0 ? 1.6 : 1);
    const bob = walking ? Math.abs(Math.sin(phase)) * 0.05 : 0;
    const lean = panic > 0 ? 0.35 : 0;
    this.e.set(0, -pose.h, lean, 'YXZ');
    this.q.setFromEuler(this.e);
    this.p.set(pose.x, bob, pose.z);
    this.s.set(1, panic > 0 ? 0.9 : 1, 1);
    this.m.compose(this.p, this.q, this.s);
    this.bodies.setMatrixAt(i, this.m);
    this.bodies.setColorAt(i, bodyColor);
    this.p.set(pose.x, 1.68 + bob, pose.z);
    this.s.set(1, 1, 1);
    this.m.compose(this.p, this.q, this.s);
    this.heads.setMatrixAt(i, this.m);
    this.heads.setColorAt(i, skin);

    for (let l = 0; l < 2; l++) {
      const swing = walking ? Math.sin(phase + l * Math.PI) * 0.7 : 0;
      this.e.set(0, -pose.h, swing, 'YXZ');
      this.q.setFromEuler(this.e);
      this.p.set(pose.x, 0.62 + bob, pose.z);
      this.m.compose(this.p, this.q, this.s);
      // offset each leg sideways in the pedestrian's local z axis
      this.m.multiply(this.shift.makeTranslation(0, 0, l === 0 ? -0.11 : 0.11));
      this.legs.setMatrixAt(legIndex + l, this.m);
      this.legs.setColorAt(legIndex + l, pants);
    }
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.bodies.dispose();
    this.heads.dispose();
    this.legs.dispose();
  }
}
