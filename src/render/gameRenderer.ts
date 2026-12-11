import * as THREE from 'three';
import type { GameEvent, PropKind } from '../core/events';
import type { SimState, Vec2, WorldMap } from '../sim/types';
import { CameraRig, type CameraTarget } from './camera';
import { City } from './cityBuilder';
import { Effects } from './effects';
import { OcclusionGrid } from './occlusion';
import { PoseBuffer, type Pose } from './interp';
import { forwardSpeed } from './kinematics';
import { People } from './people';
import { Props } from './props';
import { QUALITY_PRESETS, QualityGovernor, type QualityLevel } from './quality';
import { SkySystem } from './sky';
import { VehicleMeshes } from './vehicleMeshes';
import { Water } from './water';

/** Constructor options for the renderer. */
export interface RendererOptions {
  quality?: QualityLevel;
  /** Downscale automatically when frames take longer than 20 ms (default true). */
  autoQuality?: boolean;
  /** Called when the WebGL context is lost (true) or restored (false). */
  onContextChange?: (lost: boolean) => void;
}

/** Numbers for the F3 overlay. */
export interface RenderStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  pixelRatio: number;
  quality: QualityLevel;
  timeOfDay: string;
}

export interface ScreenPoint {
  x: number;
  y: number;
  /** True when the point is behind the camera (x, y are mirrored so arrows still point the right way). */
  behind: boolean;
}

/** A pose jump bigger than this between frames is a teleport or respawn: the camera snaps instead of easing. */
const TELEPORT_SNAP_M = 30;

const DEBRIS: Partial<Record<PropKind, string[]>> = {
  hydrant: ['#6ad0ff', '#d6322e', '#ffffff'],
  fruit_stand: ['#e84a3c', '#ffb02e', '#6cc04a', '#ffd84a'],
  mailbox: ['#2f6fd0', '#ffffff'],
  bench: ['#9a6a40', '#6a4528'],
  cone: ['#ff7a1f', '#ffffff'],
  trash_can: ['#8a9a90', '#4e6a5e', '#e8e0c0'],
  lamp: ['#59586e', '#ffe9a8'],
};

/**
 * The 3D view of the game. Reads SimState only and never mutates it. Owns the three.js scene and every GPU
 * resource: static city, water, sky, vehicles, people, props and effects, plus the chase camera and quality control.
 */
export class GameRenderer {
  /** Camera rig; `rig.yaw` is the heading input should be relative to. */
  readonly rig = new CameraRig();

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly sky: SkySystem;
  private readonly city: City;
  private readonly water: Water;
  private readonly vehicles = new VehicleMeshes();
  private readonly people = new People();
  private readonly props: Props;
  private readonly effects = new Effects();
  private readonly playerBuf = new PoseBuffer();
  private readonly governor: QualityGovernor;
  private readonly autoQuality: boolean;
  private readonly cleanup: (() => void)[] = [];
  private readonly occluders: OcclusionGrid;

  private level: QualityLevel;
  private width = 1;
  private height = 1;
  private now = 0;
  private fps = 60;
  private frameMs = 16;
  private lastPose: Pose = { x: 0, z: 0, h: 0 };
  private lastFoot: Pose | null = null;
  private footSpeed = 0;
  private hasPose = false;
  private readonly tmp = new THREE.Vector3();
  private readonly scratch: Pose = { x: 0, z: 0, h: 0 };

  constructor(
    canvas: HTMLCanvasElement,
    private readonly world: WorldMap,
    opts: RendererOptions = {},
  ) {
    this.level = opts.quality ?? 'high';
    this.autoQuality = opts.autoQuality ?? true;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: this.level !== 'low',
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    this.occluders = new OcclusionGrid(world.bounds, world.buildings);
    this.rig.setOccluders(this.occluders);
    this.sky = new SkySystem(this.scene);
    this.city = new City(world);
    this.water = new Water(world.water);
    this.props = new Props(world);
    this.scene.add(this.city.group, this.water.group, this.vehicles.group, this.people.group, this.props.group, this.effects.group);

    this.governor = new QualityGovernor(this.level, (level, scale) => {
      this.level = level;
      this.applyQuality(scale);
    });

    const onLost = (e: Event): void => {
      e.preventDefault();
      opts.onContextChange?.(true);
    };
    const onRestored = (): void => opts.onContextChange?.(false);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    this.cleanup.push(() => {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    });

    this.applyQuality(1);
    this.resize(canvas.clientWidth || 1280, canvas.clientHeight || 720);
  }

  /** Current camera yaw (sim heading convention) for camera-relative input. */
  get cameraYaw(): number {
    return this.rig.yaw;
  }

  /** 0..1 intensity of the speed effect (FOV widening). */
  get speedFactor(): number {
    return this.rig.speedFactor;
  }

  /** Jump the day-night clock (0 golden hour .. 1, wraps). */
  setClock(clock: number): void {
    this.sky.setClock(clock);
  }

  /** Hand the sky to the night clock: from now on the time of day only changes through setClock. */
  setClockDriven(on: boolean): void {
    this.sky.setDriven(on);
  }

  /** Name of the current moment of the day, for radio chatter. */
  get timeOfDay(): string {
    return this.sky.env.label;
  }

  /** Set the CSS size of the viewport. */
  resize(width: number, height: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.renderer.setSize(this.width, this.height, false);
    this.rig.resize(this.width, this.height);
  }

  /** Change the quality preset (resets the automatic downscale). */
  setQuality(level: QualityLevel): void {
    this.level = level;
    this.governor.reset(level);
    this.applyQuality(1);
  }

  get quality(): QualityLevel {
    return this.level;
  }

  /** Show the title-screen fly-around instead of the chase camera. */
  setAttract(on: boolean): void {
    this.rig.setAttract(on ? this.attractCentre() : null);
  }

  /** Put the gig beacon over a position (null hides it). */
  setTarget(pos: Vec2 | null): void {
    this.effects.setBeacon(pos);
  }

  /** Remember current positions; call right before each sim step so frames can interpolate. */
  capture(state: SimState): void {
    this.vehicles.capture(state);
    this.people.capture(state);
    this.capturePlayer(state);
  }

  /** React to a sim event with visual feedback (sparks, debris, shake). */
  handleEvent(e: GameEvent): void {
    const { x, z, h } = this.lastPose;
    switch (e.type) {
      case 'crash':
        this.rig.shake(THREE.MathUtils.clamp(e.speed / 20, 0.25, 1.4));
        if (this.particlesOn()) {
          this.effects.burst(x + Math.cos(h) * 2, 0.8, z + Math.sin(h) * 2, {
            count: Math.min(36, 8 + Math.round(e.speed)),
            speed: 5 + e.speed * 0.25,
            up: 4,
            life: 0.6,
            size: 0.13,
            endScale: 0.1,
            colors: ['#fff2a0', '#ffb040', '#ffffff'],
          });
        }
        break;
      case 'prop_smashed':
        this.rig.shake(0.18);
        if (this.particlesOn()) {
          this.effects.burst(x + Math.cos(h) * 3.2, 0.7, z + Math.sin(h) * 3.2, {
            count: 14,
            speed: 4.5,
            up: 4.5,
            life: 0.9,
            size: 0.22,
            endScale: 0.5,
            colors: DEBRIS[e.prop] ?? ['#cccccc'],
          });
        }
        break;
      case 'big_air':
        this.rig.shake(Math.min(0.9, 0.3 + e.airTime * 0.2));
        break;
      default:
        break;
    }
  }

  /** Project a world point to canvas pixels (for HUD arrows and markers). */
  worldToScreen(x: number, y: number, z: number): ScreenPoint {
    const cam = this.rig.camera;
    this.tmp.set(x, y, z).applyMatrix4(cam.matrixWorldInverse);
    const behind = this.tmp.z > 0;
    this.tmp.set(x, y, z).project(cam);
    let sx = (this.tmp.x * 0.5 + 0.5) * this.width;
    let sy = (-this.tmp.y * 0.5 + 0.5) * this.height;
    if (behind) {
      sx = this.width - sx;
      sy = this.height - sy;
    }
    return { x: sx, y: sy, behind };
  }

  /** Draw one frame. `alpha` is the fraction of the next sim step the accumulator has already consumed. */
  update(state: SimState, alpha: number, dt: number): void {
    this.now += dt;
    const q = QUALITY_PRESETS[this.level];
    this.occluders.addProps(state.props);

    const target = this.followTarget(state, alpha, dt);
    this.rig.update(target, dt, this.now);
    const cam = this.rig.camera;
    cam.updateMatrixWorld();

    this.sky.update(dt, cam.position);
    const env = this.sky.env;
    this.city.setEnv(env);
    this.city.cull(cam.position.x, cam.position.z, q.drawDistance);
    this.water.update(this.now, env);
    this.scene.fog = this.sky.fog;
    this.sky.fog.far = q.fogFar;
    this.sky.fog.near = Math.min(60, q.fogFar * 0.2);

    this.effects.beginFrame();
    this.vehicles.update(state, alpha, dt, this.now, cam, env, q.drawDistance);
    this.people.update(state, alpha, dt, this.now, cam, q.drawDistance, q.maxPeds);
    this.props.update(state, this.now, cam, env, q.drawDistance);
    this.updateEffects(state, dt, q.particles);
    this.effects.update(dt, this.now);

    this.renderer.render(this.scene, cam);

    // Frame statistics come from the browser frame interval, not the CPU time of this call.
    const ms = dt * 1000;
    this.frameMs += (ms - this.frameMs) * 0.1;
    this.fps = 1000 / Math.max(1, this.frameMs);
    if (this.autoQuality && dt > 0 && dt < 0.5) this.governor.record(ms, dt);
  }

  /** Numbers for the debug overlay. */
  stats(): RenderStats {
    const info = this.renderer.info;
    return {
      fps: this.fps,
      frameMs: this.frameMs,
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      pixelRatio: this.renderer.getPixelRatio(),
      quality: this.level,
      timeOfDay: this.sky.env.label,
    };
  }

  dispose(): void {
    for (const c of this.cleanup) c();
    this.city.dispose();
    this.water.dispose();
    this.vehicles.dispose();
    this.people.dispose();
    this.props.dispose();
    this.effects.dispose();
    this.sky.dispose();
    this.renderer.dispose();
  }

  // ---------- internals ----------

  private applyQuality(scale: number): void {
    const q = QUALITY_PRESETS[this.level];
    const dpr = Math.min(window.devicePixelRatio || 1, q.maxPixelRatio) * scale;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);
  }

  private particlesOn(): boolean {
    return QUALITY_PRESETS[this.level].particles;
  }

  private attractCentre(): { x: number; z: number } {
    const b = this.world.bounds;
    const landmark = this.world.landmarks[0];
    return landmark ? { x: landmark.pos.x, z: landmark.pos.z } : { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 };
  }

  private capturePlayer(state: SimState): void {
    const p = state.player;
    const v = p.vehicleId !== null ? state.vehicles.find((c) => c.id === p.vehicleId) : undefined;
    this.playerBuf.begin();
    if (v) this.playerBuf.put(0, v.pos, v.heading);
    else this.playerBuf.put(0, p.pos, p.heading);
    this.playerBuf.end();
  }

  private followTarget(state: SimState, alpha: number, dt: number): CameraTarget {
    const p = state.player;
    const v = p.vehicleId !== null ? state.vehicles.find((c) => c.id === p.vehicleId) : undefined;
    const src = v ?? p;
    const pose = this.playerBuf.sample(0, src.pos, src.heading, alpha, this.scratch);
    if (this.hasPose && Math.hypot(pose.x - this.lastPose.x, pose.z - this.lastPose.z) > TELEPORT_SNAP_M) this.rig.snap();
    this.lastPose = { x: pose.x, z: pose.z, h: pose.h };
    this.hasPose = true;

    if (v) {
      this.lastFoot = null;
      const fs = forwardSpeed(v);
      const moving = Math.hypot(v.vel.x, v.vel.z) > 1;
      return {
        x: pose.x,
        z: pose.z,
        heading: pose.h,
        velYaw: moving ? Math.atan2(v.vel.z, v.vel.x) : pose.h,
        speed: fs,
        angVel: v.angVel,
        y: v.airY * 0.6,
        mode: 'vehicle',
      };
    }
    if (this.lastFoot && dt > 0) {
      const moved = Math.hypot(pose.x - this.lastFoot.x, pose.z - this.lastFoot.z) / dt;
      this.footSpeed += (Math.min(moved, 10) - this.footSpeed) * Math.min(1, dt * 8);
    } else this.footSpeed = 0;
    this.lastFoot = { x: pose.x, z: pose.z, h: pose.h };
    return { x: pose.x, z: pose.z, heading: pose.h, velYaw: pose.h, speed: this.footSpeed, angVel: 0, y: 0, mode: 'foot' };
  }

  private updateEffects(state: SimState, dt: number, particles: boolean): void {
    const cam = this.rig.camera.position;
    this.effects.setCamera(this.rig.camera);
    for (const v of state.vehicles) {
      const pose = this.vehicles.poses.get(v.id);
      if (!pose) continue;
      const dx = pose.x - cam.x;
      const dz = pose.z - cam.z;
      if (dx * dx + dz * dz > 160 * 160) continue;
      this.effects.addBlob(pose.x, pose.z, v.model.length * 1.15, v.model.width * 1.35, pose.h);
      if (particles) this.effects.trackVehicle(v, pose, dt);
    }
    if (state.player.mode === 'foot' && this.people.playerPose) {
      const pp = this.people.playerPose;
      this.effects.addBlob(pp.x, pp.z, 1, 1, pp.h);
    }
  }
}
