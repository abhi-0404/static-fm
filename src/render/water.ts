import * as THREE from 'three';
import type { Rect } from '../sim/types';
import type { DayEnv } from './sky';

/** Horizon sea plane size; everything outside the playable bounds that is not land reads as open water. */
const HORIZON_SIZE = 6000;
const CELL = 7;
const MAX_SEGMENTS = 160;

/**
 * Animated sea. Every water rect becomes a gently displaced grid; one big flat plane below fills the horizon.
 * One shared ShaderMaterial (fog-aware) so all water costs a handful of draw calls.
 */
export class Water {
  readonly group = new THREE.Group();
  private readonly material: THREE.ShaderMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];

  constructor(rects: Rect[]) {
    this.material = new THREE.ShaderMaterial({
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uTime: { value: 0 },
          uDeep: { value: new THREE.Color('#0a3a6a') },
          uShallow: { value: new THREE.Color('#1aa6c8') },
          uSky: { value: new THREE.Color('#ffb066') },
          uSunDir: { value: new THREE.Vector3(0, 1, 0) },
          uSunColor: { value: new THREE.Color('#ffffff') },
          uSunAmount: { value: 1 },
        },
      ]),
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWorld;
        varying vec3 vNormal;
        #include <fog_pars_vertex>
        void main() {
          vec3 p = position;
          float a = p.x * 0.16 + uTime * 1.1;
          float b = p.z * 0.21 - uTime * 0.8;
          float c = (p.x + p.z) * 0.09 + uTime * 0.55;
          p.y += sin(a) * 0.3 + sin(b) * 0.26 + sin(c) * 0.45;
          float dx = cos(a) * 0.16 * 0.3 + cos(c) * 0.09 * 0.45;
          float dz = cos(b) * 0.21 * 0.26 + cos(c) * 0.09 * 0.45;
          vNormal = normalize(vec3(-dx * 2.2, 1.0, -dz * 2.2));
          vWorld = p;
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uSky;
        uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uSunAmount;
        varying vec3 vWorld;
        varying vec3 vNormal;
        #include <fog_pars_fragment>
        void main() {
          vec3 N = normalize(vNormal);
          vec3 V = normalize(cameraPosition - vWorld);
          float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
          float band = 0.5 + 0.5 * sin(vWorld.x * 0.035 + vWorld.z * 0.027);
          vec3 col = mix(uDeep, uShallow, 0.25 + 0.35 * band + 0.4 * N.x);
          col = mix(col, uSky, fres * 0.65);
          float spec = pow(max(dot(reflect(-uSunDir, N), V), 0.0), 70.0);
          col += uSunColor * spec * uSunAmount * 1.6;
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });

    const horizon = new THREE.PlaneGeometry(HORIZON_SIZE, HORIZON_SIZE, 1, 1);
    horizon.rotateX(-Math.PI / 2);
    const horizonMesh = new THREE.Mesh(horizon, this.material);
    horizonMesh.position.y = -0.7;
    horizonMesh.frustumCulled = false;
    this.geometries.push(horizon);
    this.group.add(horizonMesh);

    for (const r of rects) {
      const w = r.maxX - r.minX;
      const d = r.maxZ - r.minZ;
      const geo = new THREE.PlaneGeometry(w, d, Math.min(MAX_SEGMENTS, Math.ceil(w / CELL)), Math.min(MAX_SEGMENTS, Math.ceil(d / CELL)));
      geo.rotateX(-Math.PI / 2);
      geo.translate((r.minX + r.maxX) / 2, 0, (r.minZ + r.maxZ) / 2);
      this.geometries.push(geo);
      const mesh = new THREE.Mesh(geo, this.material);
      mesh.position.y = -0.15;
      this.group.add(mesh);
    }
  }

  /** Follow the clock and the sky so the sea picks up sunset colours and sun glints. */
  update(time: number, env: DayEnv): void {
    const u = this.material.uniforms;
    u.uTime!.value = time;
    const n = env.night;
    (u.uDeep!.value as THREE.Color).setRGB(0.01 + 0.01 * (1 - n), 0.07 + 0.05 * (1 - n), 0.18 + 0.12 * (1 - n));
    (u.uShallow!.value as THREE.Color).setRGB(0.02 + 0.03 * (1 - n), 0.22 + 0.3 * (1 - n), 0.3 + 0.35 * (1 - n));
    (u.uSky!.value as THREE.Color).copy(env.skyHorizon);
    (u.uSunDir!.value as THREE.Vector3).copy(env.sunDir);
    (u.uSunColor!.value as THREE.Color).copy(env.sunColor);
    u.uSunAmount!.value = env.sunDir.y > -0.05 ? 1 : 0.2;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.material.dispose();
  }
}
