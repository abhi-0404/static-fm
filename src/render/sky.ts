import * as THREE from 'three';

/** Real seconds for one full day-night loop. */
export const DAY_LENGTH_SECONDS = 480;
/** The clock starts here: golden hour. */
export const START_CLOCK = 0;

interface DayKey {
  t: number;
  name: string;
  top: string;
  horizon: string;
  fog: string;
  sun: string;
  sunI: number;
  hemiSky: string;
  hemiGround: string;
  hemiI: number;
  night: number;
  /** Sun elevation in radians (negative = below the horizon). */
  elev: number;
}

/** Day-night keyframes over clock 0..1. The loop wraps from the last key back to the first (golden hour). */
const KEYS: DayKey[] = [
  { t: 0.0, name: 'golden hour', top: '#4a5fa0', horizon: '#ffb066', fog: '#e9a073', sun: '#ffb070', sunI: 2.2, hemiSky: '#ffcc99', hemiGround: '#5a4a6a', hemiI: 0.95, night: 0.15, elev: 0.16 },
  { t: 0.12, name: 'sunset', top: '#3a2a7a', horizon: '#ff5f8a', fog: '#c8587c', sun: '#ff7a60', sunI: 1.4, hemiSky: '#d080b0', hemiGround: '#4a3a6a', hemiI: 1.05, night: 0.5, elev: 0.02 },
  { t: 0.25, name: 'dusk', top: '#1a1a5a', horizon: '#7a3a9a', fog: '#4a2a70', sun: '#8060c0', sunI: 0.5, hemiSky: '#7a7ac8', hemiGround: '#2c2c5c', hemiI: 1.15, night: 0.85, elev: -0.12 },
  { t: 0.4, name: 'night', top: '#070a24', horizon: '#1c1650', fog: '#171044', sun: '#8aa0ff', sunI: 0.55, hemiSky: '#6070c0', hemiGround: '#24244c', hemiI: 1.3, night: 1, elev: -0.5 },
  { t: 0.6, name: 'late night', top: '#05071c', horizon: '#150f3c', fog: '#110b34', sun: '#8aa0ff', sunI: 0.5, hemiSky: '#5868b8', hemiGround: '#20204a', hemiI: 1.25, night: 1, elev: -0.9 },
  { t: 0.72, name: 'pre-dawn', top: '#14164a', horizon: '#6a3a7a', fog: '#3a2a60', sun: '#a080c0', sunI: 0.5, hemiSky: '#7a7ab8', hemiGround: '#2a2a58', hemiI: 1.2, night: 0.8, elev: -0.2 },
  { t: 0.8, name: 'sunrise', top: '#5a70b0', horizon: '#ffa070', fog: '#d89080', sun: '#ffa060', sunI: 1.6, hemiSky: '#ffc0a0', hemiGround: '#5a4a6a', hemiI: 0.9, night: 0.3, elev: 0.03 },
  { t: 0.88, name: 'day', top: '#3a8ee0', horizon: '#bfe6ff', fog: '#a8d4f0', sun: '#fff2d0', sunI: 2.6, hemiSky: '#cfe6ff', hemiGround: '#6a7a60', hemiI: 1.1, night: 0, elev: 0.9 },
  { t: 0.96, name: 'afternoon', top: '#4a86d0', horizon: '#ffe0b0', fog: '#ecc8a0', sun: '#ffe0a0', sunI: 2.4, hemiSky: '#ffe0c0', hemiGround: '#6a6a60', hemiI: 1.0, night: 0.05, elev: 0.5 },
];

const PARSED = KEYS.map((k) => ({
  ...k,
  cTop: new THREE.Color(k.top),
  cHorizon: new THREE.Color(k.horizon),
  cFog: new THREE.Color(k.fog),
  cSun: new THREE.Color(k.sun),
  cHemiSky: new THREE.Color(k.hemiSky),
  cHemiGround: new THREE.Color(k.hemiGround),
}));

/** The current environment, shared with water, city and effects so everything agrees on the time of day. */
export interface DayEnv {
  clock: number;
  label: string;
  /** 0 (bright day) .. 1 (full night). Drives window, sign and lamp glow. */
  night: number;
  /** 0..1 how high the sun is (0 at/below horizon). */
  daylight: number;
  fog: THREE.Color;
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  sunColor: THREE.Color;
  sunDir: THREE.Vector3;
}

function glowTexture(inner: string, outer: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.35, inner);
  grad.addColorStop(0.5, outer);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Sky dome, stars, sun, moon, fog and the two scene lights, driven by a looping day clock.
 * Starts at golden hour and takes DAY_LENGTH_SECONDS per loop.
 */
export class SkySystem {
  readonly env: DayEnv = {
    clock: START_CLOCK,
    label: 'golden hour',
    night: 0.15,
    daylight: 1,
    fog: new THREE.Color(),
    skyTop: new THREE.Color(),
    skyHorizon: new THREE.Color(),
    sunColor: new THREE.Color(),
    sunDir: new THREE.Vector3(0, 1, 0),
  };
  readonly fog = new THREE.Fog('#e9a073', 60, 420);
  readonly hemi = new THREE.HemisphereLight('#ffffff', '#444466', 1);
  readonly sunLight = new THREE.DirectionalLight('#ffffff', 1);

  private readonly dome: THREE.Mesh;
  private readonly domeMat: THREE.ShaderMaterial;
  private readonly stars: THREE.Points;
  private readonly sunSprite: THREE.Sprite;
  private readonly moonSprite: THREE.Sprite;
  private readonly textures: THREE.Texture[] = [];
  private clock = START_CLOCK;
  /** When true the clock only moves through setClock (the night clock drives it); update() just re-lights. */
  private driven = false;
  private readonly moonDir = new THREE.Vector3();
  private readonly lightDir = new THREE.Vector3();

  constructor(private readonly scene: THREE.Scene) {
    this.domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor;
        varying vec3 vDir;
        void main() {
          float h = max(vDir.y, 0.0);
          vec3 col = mix(uHorizon, uTop, pow(h, 0.55));
          col = mix(col, uHorizon * 0.55, smoothstep(0.0, -0.4, vDir.y));
          float s = max(dot(normalize(vDir), uSunDir), 0.0);
          col += uSunColor * (pow(s, 6.0) * 0.28 + pow(s, 48.0) * 0.35) * (1.0 - h * 0.6);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 24, 16), this.domeMat);
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    scene.add(this.dome);

    const starPos = new Float32Array(700 * 3);
    for (let i = 0; i < 700; i++) {
      // Deterministic pseudo-random so the sky looks the same every run.
      const u = frac(Math.sin(i * 12.9898) * 43758.5453);
      const v = frac(Math.sin(i * 78.233) * 12345.6789);
      const theta = u * Math.PI * 2;
      const y = 0.05 + v * 0.95;
      const r = Math.sqrt(1 - y * y);
      starPos.set([Math.cos(theta) * r * 950, y * 950, Math.sin(theta) * r * 950], i * 3);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: '#ffffff', size: 1.8, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }),
    );
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -9;
    scene.add(this.stars);

    const sunTex = glowTexture('rgba(255,244,214,1)', 'rgba(255,170,90,0.45)');
    const moonTex = glowTexture('rgba(222,232,255,1)', 'rgba(140,160,255,0.35)');
    this.textures.push(sunTex, moonTex);
    this.sunSprite = this.makeSprite(sunTex, 190);
    this.moonSprite = this.makeSprite(moonTex, 110);

    scene.add(this.hemi, this.sunLight, this.sunLight.target);
    scene.fog = this.fog;
    scene.background = null;
    this.update(0, new THREE.Vector3());
  }

  private makeSprite(map: THREE.Texture, size: number): THREE.Sprite {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false }));
    s.scale.set(size, size, 1);
    s.renderOrder = -8;
    s.frustumCulled = false;
    this.scene.add(s);
    return s;
  }

  /** Current clock value, 0..1. */
  get time(): number {
    return this.clock;
  }

  /** Jump the clock (debug / tests). */
  setClock(c: number): void {
    this.clock = ((c % 1) + 1) % 1;
  }

  /** Let something else (the night clock) set the time of day instead of real time. */
  setDriven(on: boolean): void {
    this.driven = on;
  }

  /** Advance the day by `dt` real seconds (unless driven) and re-light the scene around `camPos`. */
  update(dt: number, camPos: THREE.Vector3): void {
    if (!this.driven) this.clock = (this.clock + dt / DAY_LENGTH_SECONDS) % 1;
    const env = this.env;
    const i = segmentIndex(this.clock);
    const a = PARSED[i]!;
    const b = PARSED[(i + 1) % PARSED.length]!;
    const span = (b.t > a.t ? b.t : b.t + 1) - a.t;
    const f = smooth((this.clock - a.t + (this.clock < a.t ? 1 : 0)) / span);

    env.clock = this.clock;
    env.label = f < 0.5 ? a.name : b.name;
    env.night = lerp(a.night, b.night, f);
    env.skyTop.copy(a.cTop).lerp(b.cTop, f);
    env.skyHorizon.copy(a.cHorizon).lerp(b.cHorizon, f);
    env.fog.copy(a.cFog).lerp(b.cFog, f);
    env.sunColor.copy(a.cSun).lerp(b.cSun, f);
    const elev = lerp(a.elev, b.elev, f);
    env.daylight = THREE.MathUtils.clamp(elev * 2.5 + 0.2, 0, 1);
    const az = 2.2 + this.clock * 1.6;
    env.sunDir.set(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev)).normalize();
    this.moonDir.copy(env.sunDir).multiplyScalar(-1);

    this.fog.color.copy(env.fog);
    this.hemi.color.copy(a.cHemiSky).lerp(b.cHemiSky, f);
    this.hemi.groundColor.copy(a.cHemiGround).lerp(b.cHemiGround, f);
    this.hemi.intensity = lerp(a.hemiI, b.hemiI, f);

    const sunUp = elev > -0.06;
    const lightDir = sunUp ? env.sunDir : this.moonDir;
    this.sunLight.color.copy(env.sunColor);
    this.sunLight.intensity = lerp(a.sunI, b.sunI, f) * (sunUp ? 1 : 0.6);
    this.lightDir.copy(lightDir);
    this.sunLight.position.copy(camPos).addScaledVector(this.lightDir, 100);
    this.sunLight.target.position.copy(camPos);

    this.domeMat.uniforms.uTop!.value.copy(env.skyTop);
    this.domeMat.uniforms.uHorizon!.value.copy(env.skyHorizon);
    this.domeMat.uniforms.uSunDir!.value.copy(env.sunDir);
    this.domeMat.uniforms.uSunColor!.value.copy(env.sunColor);
    this.dome.position.copy(camPos);
    this.stars.position.copy(camPos);
    (this.stars.material as THREE.PointsMaterial).opacity = THREE.MathUtils.clamp((env.night - 0.55) * 2.2, 0, 1);

    this.sunSprite.position.copy(camPos).addScaledVector(env.sunDir, 880);
    this.sunSprite.visible = env.sunDir.y > -0.08;
    this.moonSprite.position.copy(camPos).addScaledVector(this.moonDir, 860);
    this.moonSprite.visible = this.moonDir.y > -0.05 && env.night > 0.4;
  }

  dispose(): void {
    this.scene.remove(this.dome, this.stars, this.sunSprite, this.moonSprite, this.hemi, this.sunLight, this.sunLight.target);
    this.dome.geometry.dispose();
    this.domeMat.dispose();
    this.stars.geometry.dispose();
    (this.stars.material as THREE.Material).dispose();
    this.sunSprite.material.dispose();
    this.moonSprite.material.dispose();
    for (const t of this.textures) t.dispose();
  }
}

function segmentIndex(clock: number): number {
  let idx = PARSED.length - 1;
  for (let i = 0; i < PARSED.length; i++) if (clock >= PARSED[i]!.t) idx = i;
  return idx;
}

function lerp(a: number, b: number, f: number): number {
  return a + (b - a) * f;
}

function smooth(x: number): number {
  const c = THREE.MathUtils.clamp(x, 0, 1);
  return c * c * (3 - 2 * c);
}

function frac(x: number): number {
  return x - Math.floor(x);
}
