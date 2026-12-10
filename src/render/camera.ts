import * as THREE from 'three';
import { damp, lerpAngle, wrapAngle } from './kinematics';

/** What the camera follows each frame (already interpolated). */
export interface CameraTarget {
  x: number;
  z: number;
  /** Facing of the car or character (radians, sim convention). */
  heading: number;
  /** Direction of travel; equals heading when slow. */
  velYaw: number;
  /** Signed speed along the facing in m/s. */
  speed: number;
  /** Yaw rate rad/s (used to look into turns). */
  angVel: number;
  /** Extra height for airborne vehicles. */
  y: number;
  mode: 'vehicle' | 'foot';
}

const BASE_FOV = 62;

/**
 * Smooth third-person rig. In a car: chases from behind, swings with a slight lag, looks ahead into turns and
 * widens the FOV with speed. On foot: closer, follows the walking direction and can be orbited with the mouse.
 * Also provides camera shake and an orbiting attract mode for the title screen.
 */
export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(BASE_FOV, 16 / 9, 0.8, 1500);

  private yawValue = 0;
  private fov = BASE_FOV;
  private lead = 0;
  private height = 3;
  private dist = 7;
  private shakeAmount = 0;
  private attractCenter: { x: number; z: number } | null = null;
  private attractAngle = 0;
  private needsSnap = true;
  private readonly look = new THREE.Vector3();

  /** Camera heading in radians (sim convention): where the camera looks along the ground. Input is relative to this. */
  get yaw(): number {
    return this.yawValue;
  }

  /** Current horizontal FOV bonus from speed, 0..1 (feeds the speed-lines overlay). */
  get speedFactor(): number {
    return THREE.MathUtils.clamp((this.fov - BASE_FOV) / 22, 0, 1);
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  /** Add camera shake (0..1.5). Larger values overwrite smaller ones, they do not stack unboundedly. */
  shake(amount: number): void {
    this.shakeAmount = Math.min(1.5, Math.max(this.shakeAmount, amount));
  }

  /** Orbit the camera around the on-foot character by `radians`. */
  nudgeYaw(radians: number): void {
    this.yawValue = wrapAngle(this.yawValue + radians);
  }

  /** Switch the title-screen fly-around on (around `center`) or off (null). */
  setAttract(center: { x: number; z: number } | null): void {
    this.attractCenter = center;
    this.needsSnap = true;
  }

  /** Jump straight to the target without easing (after teleports and respawns). */
  snap(): void {
    this.needsSnap = true;
  }

  update(target: CameraTarget, dt: number, now: number): void {
    if (this.attractCenter) {
      this.updateAttract(this.attractCenter, dt);
    } else {
      this.updateChase(target, dt);
    }
    this.applyShake(dt, now);
  }

  private updateChase(t: CameraTarget, dt: number): void {
    const snap = this.needsSnap;
    this.needsSnap = false;
    const speed = Math.abs(t.speed);
    let desired = t.heading;
    if (t.mode === 'vehicle') {
      if (t.speed > 5) desired = lerpAngle(t.heading, t.velYaw, 0.35);
      const leadTarget = THREE.MathUtils.clamp(t.angVel * 0.22, -0.45, 0.45);
      this.lead += (leadTarget - this.lead) * damp(4, dt);
      desired += this.lead;
      this.yawValue = snap ? desired : lerpAngle(this.yawValue, desired, damp(3.4, dt));
    } else {
      this.lead = 0;
      // Follow the walking direction only when moving roughly away from the camera (avoids spinning when strafing).
      const rel = Math.abs(wrapAngle(t.heading - this.yawValue));
      if (snap) this.yawValue = t.heading;
      else if (speed > 0.8 && rel < 1.1) this.yawValue = lerpAngle(this.yawValue, t.heading, damp(1.1, dt));
    }

    const s = Math.min(speed, 45);
    const distTarget = t.mode === 'vehicle' ? 7.3 + s * 0.085 : 4.8;
    const heightTarget = t.mode === 'vehicle' ? 2.9 + s * 0.018 : 2.3;
    const k = snap ? 1 : damp(4, dt);
    this.dist += (distTarget - this.dist) * k;
    this.height += (heightTarget - this.height) * k;
    const fovTarget = BASE_FOV + (t.mode === 'vehicle' ? s * 0.5 : 0);
    this.fov += (fovTarget - this.fov) * (snap ? 1 : damp(3, dt));
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }

    const dx = Math.cos(this.yawValue);
    const dz = Math.sin(this.yawValue);
    this.camera.position.set(t.x - dx * this.dist, t.y + this.height, t.z - dz * this.dist);
    const ahead = t.mode === 'vehicle' ? 3.5 + Math.min(s, 40) * 0.11 : 1.5;
    this.look.set(t.x + dx * ahead, t.y + (t.mode === 'vehicle' ? 1.0 : 1.4), t.z + dz * ahead);
    this.camera.lookAt(this.look);
  }

  private updateAttract(c: { x: number; z: number }, dt: number): void {
    this.attractAngle += dt * 0.06;
    const r = 130;
    this.camera.position.set(c.x + Math.cos(this.attractAngle) * r, 62 + Math.sin(this.attractAngle * 0.7) * 8, c.z + Math.sin(this.attractAngle) * r);
    this.look.set(c.x, 4, c.z);
    this.camera.lookAt(this.look);
    this.yawValue = this.attractAngle + Math.PI;
    this.fov += (54 - this.fov) * damp(2, dt);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
  }

  private applyShake(dt: number, now: number): void {
    if (this.shakeAmount < 0.005) {
      this.shakeAmount = 0;
      return;
    }
    const a = this.shakeAmount;
    this.camera.position.x += Math.sin(now * 53.1) * 0.28 * a;
    this.camera.position.y += Math.sin(now * 61.7 + 1.3) * 0.22 * a;
    this.camera.position.z += Math.sin(now * 47.9 + 2.1) * 0.28 * a;
    this.camera.rotation.z += Math.sin(now * 39.3) * 0.012 * a;
    this.shakeAmount *= Math.exp(-dt * 4.5);
  }
}
