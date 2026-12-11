import { garagePos } from '../sim/respray';
import type { SimState, Vec2, WorldMap } from '../sim/types';
import { h } from './dom';

/** Finds a drivable route (src/sim/nav.ts findRoute). */
export type RouteFn = (world: WorldMap, from: Vec2, to: Vec2) => Vec2[];

const SIZE = 210;
const VIEW_RADIUS_M = 150;
/** Pixels per metre of the pre-rendered world layer. */
const STATIC_SCALE = 1.25;
const ROUTE_REFRESH_S = 1;
const ROUTE_MOVE_M = 25;

/**
 * Circular minimap that rotates with the player. The static world (water, roads, buildings) is drawn once to an
 * offscreen canvas; each frame only blits it and draws dynamic markers: landmarks, GPS route, target, police.
 */
export class Minimap {
  readonly element: HTMLElement;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly layer: HTMLCanvasElement;
  private readonly dpr: number;
  private route: Vec2[] = [];
  private routeAge = 99;
  private routeFrom: Vec2 = { x: 0, z: 0 };
  private routeTo: Vec2 | null = null;
  private time = 0;
  private highlight: Vec2 | null = null;

  constructor(
    private readonly world: WorldMap,
    private readonly routeFn: RouteFn,
  ) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas = h('canvas', { width: SIZE * this.dpr, height: SIZE * this.dpr, class: 'minimap-canvas' });
    this.ctx = this.canvas.getContext('2d')!;
    this.layer = this.renderStaticLayer();
    this.element = h('div', { class: 'minimap hidden' }, this.canvas, h('div', { class: 'minimap-ring' }));
  }

  show(on: boolean): void {
    this.element.classList.toggle('hidden', !on);
  }

  /** Mark a place (the onboarding "talk to a local" hint) with a pulsing green ring, or clear it with null. */
  setHighlight(pos: Vec2 | null): void {
    this.highlight = pos;
  }

  /** Redraw. `target` is the current gig step position (or null); `heading` is the player's facing. */
  update(state: SimState, target: Vec2 | null, dt: number): void {
    this.time += dt;
    this.routeAge += dt;
    this.refreshRoute(state, target);

    const ctx = this.ctx;
    const s = (SIZE * this.dpr) / (VIEW_RADIUS_M * 2);
    const half = (SIZE * this.dpr) / 2;
    const px = state.player.pos.x;
    const pz = state.player.pos.z;
    const heading = this.playerHeading(state);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, SIZE * this.dpr, SIZE * this.dpr);
    ctx.fillStyle = '#080522';
    ctx.fillRect(0, 0, SIZE * this.dpr, SIZE * this.dpr);

    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(-Math.PI / 2 - heading);
    ctx.scale(s, s);
    ctx.translate(-px, -pz);
    const b = this.world.bounds;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.layer, b.minX, b.minZ, b.maxX - b.minX, b.maxZ - b.minZ);

    this.drawRoute(ctx, s);
    this.drawLandmarks(ctx, s);
    // While wanted, the respray garage gets a pulsing marker (clamped to the rim) so the escape route is easy to find.
    const garage = state.player.heat > 0 ? garagePos(state) : null;
    if (garage) this.drawGarage(ctx, garage, s, px, pz, heading);
    this.drawPolice(ctx, state, s);
    if (this.highlight) this.drawHighlight(ctx, this.highlight, s, px, pz);
    if (target) this.drawTarget(ctx, target, s, px, pz);
    ctx.restore();

    this.drawPlayer(ctx, half);
    this.drawNorth(ctx, half, heading);
  }

  private playerHeading(state: SimState): number {
    const p = state.player;
    if (p.vehicleId !== null) {
      const v = state.vehicles.find((c) => c.id === p.vehicleId);
      if (v) return v.heading;
    }
    return p.heading;
  }

  private refreshRoute(state: SimState, target: Vec2 | null): void {
    if (!target) {
      this.route = [];
      this.routeTo = null;
      return;
    }
    const from = state.player.pos;
    const targetChanged = !this.routeTo || this.routeTo.x !== target.x || this.routeTo.z !== target.z;
    const moved = Math.hypot(from.x - this.routeFrom.x, from.z - this.routeFrom.z) > ROUTE_MOVE_M;
    if (targetChanged || (this.routeAge > ROUTE_REFRESH_S && moved)) {
      this.routeAge = 0;
      this.routeFrom = { x: from.x, z: from.z };
      this.routeTo = { x: target.x, z: target.z };
      try {
        this.route = this.routeFn(this.world, from, target);
      } catch {
        this.route = [];
      }
    }
  }

  private drawRoute(ctx: CanvasRenderingContext2D, s: number): void {
    if (this.route.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(this.route[0]!.x, this.route[0]!.z);
    for (let i = 1; i < this.route.length; i++) ctx.lineTo(this.route[i]!.x, this.route[i]!.z);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(25,240,255,0.35)';
    ctx.lineWidth = 9 / s;
    ctx.stroke();
    ctx.strokeStyle = '#19f0ff';
    ctx.lineWidth = 3.5 / s;
    ctx.stroke();
  }

  private drawLandmarks(ctx: CanvasRenderingContext2D, s: number): void {
    ctx.fillStyle = '#ffe34d';
    ctx.strokeStyle = '#0b0720';
    ctx.lineWidth = 1.5 / s;
    const r = 6 / s;
    for (const l of this.world.landmarks) {
      ctx.beginPath();
      ctx.moveTo(l.pos.x, l.pos.z - r);
      ctx.lineTo(l.pos.x + r, l.pos.z);
      ctx.lineTo(l.pos.x, l.pos.z + r);
      ctx.lineTo(l.pos.x - r, l.pos.z);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  /** Spritz & Shine: a pink pulse with a paint drop, drawn upright even though the map rotates. */
  private drawGarage(ctx: CanvasRenderingContext2D, g: Vec2, s: number, px: number, pz: number, heading: number): void {
    const dx = g.x - px;
    const dz = g.z - pz;
    const d = Math.hypot(dx, dz);
    const limit = VIEW_RADIUS_M - 16;
    const k = d > limit ? limit / d : 1;
    const pulse = 1 + 0.2 * Math.sin(this.time * 4);
    const u = 1 / s;
    ctx.save();
    ctx.translate(px + dx * k, pz + dz * k);
    ctx.rotate(Math.PI / 2 + heading);
    ctx.fillStyle = 'rgba(255,43,214,0.35)';
    ctx.strokeStyle = '#ff2bd6';
    ctx.lineWidth = 2.5 * u;
    ctx.beginPath();
    ctx.arc(0, 0, 11 * pulse * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0b0720';
    ctx.lineWidth = 1.2 * u;
    ctx.beginPath();
    ctx.moveTo(0, -6 * u);
    ctx.bezierCurveTo(5 * u, -0.5 * u, 5 * u, 5 * u, 0, 5 * u);
    ctx.bezierCurveTo(-5 * u, 5 * u, -5 * u, -0.5 * u, 0, -6 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawPolice(ctx: CanvasRenderingContext2D, state: SimState, s: number): void {
    const blink = Math.floor(this.time * 5) % 2 === 0;
    for (const v of state.vehicles) {
      if (v.role !== 'police') continue;
      ctx.fillStyle = blink ? '#ff2a2a' : '#3a60ff';
      ctx.beginPath();
      ctx.arc(v.pos.x, v.pos.z, 5 / s, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawHighlight(ctx: CanvasRenderingContext2D, t: Vec2, s: number, px: number, pz: number): void {
    const dx = t.x - px;
    const dz = t.z - pz;
    const d = Math.hypot(dx, dz);
    const limit = VIEW_RADIUS_M - 14;
    const k = d > limit ? limit / d : 1;
    const pulse = 1 + 0.3 * Math.sin(this.time * 5);
    ctx.strokeStyle = '#7dff6a';
    ctx.fillStyle = 'rgba(125,255,106,0.25)';
    ctx.lineWidth = 3 / s;
    ctx.beginPath();
    ctx.arc(px + dx * k, pz + dz * k, 11 * pulse / s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  private drawTarget(ctx: CanvasRenderingContext2D, t: Vec2, s: number, px: number, pz: number): void {
    const dx = t.x - px;
    const dz = t.z - pz;
    const d = Math.hypot(dx, dz);
    const limit = VIEW_RADIUS_M - 14;
    const k = d > limit ? limit / d : 1;
    const x = px + dx * k;
    const z = pz + dz * k;
    const pulse = 1 + 0.25 * Math.sin(this.time * 6);
    ctx.fillStyle = '#ff2bd6';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2 / s;
    ctx.beginPath();
    ctx.arc(x, z, 7 * pulse / s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, half: number): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const r = 9 * this.dpr;
    ctx.translate(half, half);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.75, r * 0.8);
    ctx.lineTo(0, r * 0.4);
    ctx.lineTo(-r * 0.75, r * 0.8);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ff2bd6';
    ctx.lineWidth = 2 * this.dpr;
    ctx.fill();
    ctx.stroke();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  private drawNorth(ctx: CanvasRenderingContext2D, half: number, heading: number): void {
    const a = -Math.PI / 2 - heading - Math.PI / 2;
    const r = half - 11 * this.dpr;
    ctx.font = `bold ${12 * this.dpr}px "Trebuchet MS", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ff2bd6';
    ctx.fillText('N', half + Math.cos(a) * r, half + Math.sin(a) * r);
  }

  private renderStaticLayer(): HTMLCanvasElement {
    const b = this.world.bounds;
    const w = Math.ceil((b.maxX - b.minX) * STATIC_SCALE);
    const hgt = Math.ceil((b.maxZ - b.minZ) * STATIC_SCALE);
    const layer = h('canvas', { width: w, height: hgt });
    const g = layer.getContext('2d')!;
    g.scale(STATIC_SCALE, STATIC_SCALE);
    g.translate(-b.minX, -b.minZ);

    g.fillStyle = '#1b1840';
    g.fillRect(b.minX, b.minZ, b.maxX - b.minX, b.maxZ - b.minZ);
    for (const d of this.world.districts) {
      g.fillStyle = DISTRICT_TINT[d.id] ?? '#1b1840';
      g.fillRect(d.rect.minX, d.rect.minZ, d.rect.maxX - d.rect.minX, d.rect.maxZ - d.rect.minZ);
    }
    g.fillStyle = '#0d2a5c';
    for (const r of this.world.water) g.fillRect(r.minX, r.minZ, r.maxX - r.minX, r.maxZ - r.minZ);
    g.fillStyle = '#322f66';
    for (const bd of this.world.buildings) g.fillRect(bd.rect.minX, bd.rect.minZ, bd.rect.maxX - bd.rect.minX, bd.rect.maxZ - bd.rect.minZ);
    g.strokeStyle = '#6a68a8';
    g.lineCap = 'butt';
    for (const r of this.world.roads) {
      g.lineWidth = r.width;
      g.beginPath();
      g.moveTo(r.a.x, r.a.z);
      g.lineTo(r.b.x, r.b.z);
      g.stroke();
    }
    return layer;
  }

  dispose(): void {
    this.element.remove();
  }
}

const DISTRICT_TINT: Record<string, string> = {
  downtown: '#1d1b46',
  docks: '#242237',
  beach: '#3a3550',
  hills: '#183a3a',
  old_town: '#2e2236',
};
