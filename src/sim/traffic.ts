/**
 * Civilian cars: traffic that follows lanes on the road graph (keeping right, yielding at intersections),
 * and parked cars along the kerb. Police on patrol reuse the same lane driver.
 */
import type { SimContext } from './context';
import { driveToward, obstacleAhead } from './drive';
import { ROAD_X, ROAD_Z } from './layout';
import { clamp, dist } from './math';
import { type NavGraph, getNavGraph } from './nav';
import type { Vec2, Vehicle, VehicleRole } from './types';
import { CIVILIAN_MODELS, VEHICLE_COLORS } from './vehicleModels';
import { type DriveInput, IDLE_INPUT, speedOf, stepVehicleDynamics } from './vehicle';

interface LaneBrain {
  from: number;
  to: number;
  next: number;
  /** Personality: scales cruise speed. */
  pace: number;
  stuck: number;
  /** Obstacle ahead from the last look (refreshed every few steps). */
  ahead: { gap: number; speed: number } | null;
}

interface Claim {
  axis: 'x' | 'z' | null;
  until: number;
}

/** Lane centre as a fraction of the road half width (leaves room for parked cars at the kerb). */
const LANE_FRACTION = 0.38;
const AVENUE_CRUISE = 12.5;
const STREET_CRUISE = 10.5;
/** Seconds without moving before a traffic car is teleported somewhere else. */
const STUCK_LIMIT = 14;

export class TrafficSystem {
  private readonly graph: NavGraph;
  private readonly brains = new Map<number, LaneBrain>();
  private readonly claims: Claim[];
  private readonly input: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  private readonly target: Vec2 = { x: 0, z: 0 };

  constructor(private readonly ctx: SimContext) {
    this.graph = getNavGraph(ctx.state.world);
    this.claims = this.graph.nodes.map(() => ({ axis: null, until: 0 }));
  }

  /** Spawn the initial population. Traffic and parked cars never overlap each other. */
  populate(traffic: number, parked: number): void {
    for (let i = 0; i < traffic; i++) {
      const v = this.spawn(CIVILIAN_MODELS[this.ctx.rng.int(0, CIVILIAN_MODELS.length - 1)]!, 'traffic', 0);
      if (!v) break;
    }
    this.populateParked(parked);
  }

  /** Create a vehicle on a random lane of the road graph, at least `minPlayerDist` from the player. */
  spawn(model: Vehicle['model'], role: VehicleRole, minPlayerDist: number, maxPlayerDist = Infinity): Vehicle | null {
    const v = this.ctx.addVehicle(model, this.ctx.rng.pick(VEHICLE_COLORS), role, { x: 0, z: 0 }, 0);
    if (!this.placeOnLane(v, minPlayerDist, maxPlayerDist)) {
      this.ctx.removeVehicle(v.id);
      return null;
    }
    return v;
  }

  /** Put an existing vehicle on a free lane position between `minPlayerDist` and `maxPlayerDist` from the player. Returns false if none was found. */
  placeOnLane(v: Vehicle, minPlayerDist: number, maxPlayerDist = Infinity): boolean {
    const { rng, state } = this.ctx;
    const g = this.graph;
    const playerPos = state.player.pos;
    for (let attempt = 0; attempt < 60; attempt++) {
      const from = rng.int(0, g.nodes.length - 1);
      const edges = g.adj[from]!.filter((e) => g.adj[e.to]!.length >= 2 && state.world.roads[e.roadId]!.name !== 'Halcyon Pier');
      if (edges.length === 0) continue;
      const edge = rng.pick(edges);
      const a = g.nodes[from]!;
      const b = g.nodes[edge.to]!;
      const t = rng.range(0.15, 0.85);
      const dx = (b.x - a.x) / edge.cost;
      const dz = (b.z - a.z) / edge.cost;
      const lane = (state.world.roads[edge.roadId]!.width / 2) * LANE_FRACTION;
      const x = a.x + dx * edge.cost * t - dz * lane;
      const z = a.z + dz * edge.cost * t + dx * lane;
      const fromPlayer = Math.hypot(x - playerPos.x, z - playerPos.z);
      if (fromPlayer < minPlayerDist || fromPlayer > maxPlayerDist) continue;
      if (this.ctx.vehiclesNear(x, z, 9).some((o) => o !== v)) continue;
      const pace = rng.range(0.85, 1.1);
      v.pos.x = x;
      v.pos.z = z;
      v.heading = Math.atan2(dz, dx);
      v.vel.x = dx * 6;
      v.vel.z = dz * 6;
      v.angVel = 0;
      v.damage = 0;
      v.airY = 0;
      v.airVelY = 0;
      this.brains.set(v.id, { from, to: edge.to, next: this.pickNext(edge.to, from), pace, stuck: 0, ahead: null });
      this.ctx.reindex();
      return true;
    }
    return false;
  }

  /** Drive every traffic car for one step and let idle cars coast to a halt. */
  update(dt: number): void {
    for (const v of this.ctx.state.vehicles) {
      if (v.role === 'traffic') this.driveLane(v, dt);
      else if (v.role === 'parked' || v.role === 'abandoned') coastIdle(v, dt);
    }
    if (this.ctx.state.tick % 240 === 0) this.forgetGone();
  }

  /** Follow the lane graph for one step (used by traffic and by patrolling police). Applies dynamics. */
  driveLane(v: Vehicle, dt: number, paceScale = 1): void {
    const { state } = this.ctx;
    const g = this.graph;
    let brain = this.brains.get(v.id) ?? this.adopt(v);
    let edge = g.adj[brain.from]!.find((e) => e.to === brain.to);
    if (!edge) {
      brain = this.adopt(v);
      edge = g.adj[brain.from]!.find((e) => e.to === brain.to)!;
    }
    const a = g.nodes[brain.from]!;
    const b = g.nodes[brain.to]!;
    let dx = (b.x - a.x) / edge.cost;
    let dz = (b.z - a.z) / edge.cost;
    let along = (v.pos.x - a.x) * dx + (v.pos.z - a.z) * dz;
    if (edge.cost - along < 3) {
      brain.from = brain.to;
      brain.to = brain.next;
      brain.next = this.pickNext(brain.to, brain.from);
      edge = g.adj[brain.from]!.find((e) => e.to === brain.to)!;
      const na = g.nodes[brain.from]!;
      const nb = g.nodes[brain.to]!;
      dx = (nb.x - na.x) / edge.cost;
      dz = (nb.z - na.z) / edge.cost;
      along = (v.pos.x - na.x) * dx + (v.pos.z - na.z) * dz;
    }
    const road = state.world.roads[edge.roadId]!;
    const laneOffset = (road.width / 2) * LANE_FRACTION;
    const start = g.nodes[brain.from]!;
    const end = g.nodes[brain.to]!;
    const remaining = edge.cost - along;
    const speed = speedOf(v);
    const look = 7 + speed * 0.4;
    const t = this.target;
    let desired = (road.width >= 16 ? AVENUE_CRUISE : STREET_CRUISE) * brain.pace * paceScale;

    if (remaining > look) {
      t.x = start.x + dx * (along + look) - dz * laneOffset;
      t.z = start.z + dz * (along + look) + dx * laneOffset;
    } else {
      const nxt = g.nodes[brain.next]!;
      const nl = Math.max(1, dist(end, nxt));
      const ndx = (nxt.x - end.x) / nl;
      const ndz = (nxt.z - end.z) / nl;
      const nRoad = state.world.roads[g.adj[brain.to]!.find((e) => e.to === brain.next)!.roadId]!;
      const nLane = (nRoad.width / 2) * LANE_FRACTION;
      const carry = Math.min(look - remaining, nl);
      t.x = end.x + ndx * carry - ndz * nLane;
      t.z = end.z + ndz * carry + ndx * nLane;
      if (Math.abs(dx * ndz - dz * ndx) > 0.5 || dx * ndx + dz * ndz < 0) desired = Math.min(desired, 6.5 + remaining * 0.15);
    }

    desired = this.yieldAtIntersection(brain, dx, dz, along, edge.cost, desired);
    if ((state.tick + v.id) % 3 === 0) {
      brain.ahead = obstacleAhead(v, this.ctx.vehiclesNear(v.pos.x, v.pos.z, 12 + speed * 1.2), 10 + speed * 1.2);
    }
    const ahead = brain.ahead;
    if (ahead) desired = Math.min(desired, Math.max(0, ahead.speed + (ahead.gap - 4) * 0.7));

    driveToward(v, t, desired, this.input);
    if (desired < 0.3 && speed < 1) {
      this.input.throttle = 0;
      this.input.brake = 0;
    }
    stepVehicleDynamics(v, this.input, dt);
    brain.stuck = speed < 0.4 ? brain.stuck + dt : 0;
    if (brain.stuck > STUCK_LIMIT && (v.role === 'traffic' || v.role === 'police')) {
      if (this.placeOnLane(v, 90)) brain.stuck = 0;
    }
  }

  /** Cross-traffic yielding: one axis owns an intersection at a time, the other waits at the stop line. */
  private yieldAtIntersection(brain: LaneBrain, dx: number, dz: number, along: number, len: number, desired: number): number {
    const time = this.ctx.state.time;
    const axis: 'x' | 'z' = Math.abs(dx) > Math.abs(dz) ? 'x' : 'z';
    if (along < 10) this.refreshClaim(brain.from, axis, time);
    const remaining = len - along;
    if (remaining > 24) return desired;
    const claim = this.claims[brain.to]!;
    if (claim.axis === null || claim.until < time || claim.axis === axis) {
      claim.axis = axis;
      claim.until = time + 0.8;
      return desired;
    }
    return Math.min(desired, clamp((remaining - 13) * 0.9, 0, desired));
  }

  private refreshClaim(node: number, axis: 'x' | 'z', time: number): void {
    const claim = this.claims[node]!;
    if (claim.axis === null || claim.until < time || claim.axis === axis) {
      claim.axis = axis;
      claim.until = Math.max(claim.until, time + 0.8);
    }
  }

  /** Give a vehicle that was not spawned on the graph a lane brain based on its nearest road edge. */
  private adopt(v: Vehicle): LaneBrain {
    const g = this.graph;
    let best = { from: 0, to: 0, d: Infinity };
    g.adj.forEach((edges, from) => {
      for (const e of edges) {
        const a = g.nodes[from]!;
        const b = g.nodes[e.to]!;
        const ex = (b.x - a.x) / e.cost;
        const ez = (b.z - a.z) / e.cost;
        if (ex * Math.cos(v.heading) + ez * Math.sin(v.heading) < 0.3) continue;
        const along = clamp((v.pos.x - a.x) * ex + (v.pos.z - a.z) * ez, 0, e.cost);
        const d = Math.hypot(a.x + ex * along - v.pos.x, a.z + ez * along - v.pos.z);
        if (d < best.d) best = { from, to: e.to, d };
      }
    });
    const brain: LaneBrain = { from: best.from, to: best.to, next: this.pickNext(best.to, best.from), pace: 1, stuck: 0, ahead: null };
    this.brains.set(v.id, brain);
    return brain;
  }

  /** Choose the node after `node`: favour going straight, avoid dead ends and U-turns. */
  private pickNext(node: number, from: number): number {
    const g = this.graph;
    const options = g.adj[node]!.filter((e) => e.to !== from && g.adj[e.to]!.length >= 2);
    if (options.length === 0) return from;
    const a = g.nodes[from]!;
    const n = g.nodes[node]!;
    const weights = options.map((e) => {
      const b = g.nodes[e.to]!;
      const dot = ((n.x - a.x) * (b.x - n.x) + (n.z - a.z) * (b.z - n.z)) / (dist(a, n) * dist(n, b));
      return dot > 0.9 ? 3 : 1.5;
    });
    let roll = this.ctx.rng.next() * weights.reduce((s, w) => s + w, 0);
    for (let i = 0; i < options.length; i++) {
      if ((roll -= weights[i]!) < 0) return options[i]!.to;
    }
    return options[options.length - 1]!.to;
  }

  private forgetGone(): void {
    const alive = new Set(this.ctx.state.vehicles.map((v) => v.id));
    for (const id of this.brains.keys()) if (!alive.has(id)) this.brains.delete(id);
  }

  private populateParked(count: number): void {
    const { rng, state } = this.ctx;
    const roads = state.world.roads.filter((r) => r.name !== 'Halcyon Pier');
    let placed = 0;
    for (let attempt = 0; attempt < count * 30 && placed < count; attempt++) {
      const road = rng.pick(roads);
      const crossings: readonly number[] = road.axis === 'x' ? ROAD_X : ROAD_Z;
      const lo = road.axis === 'x' ? road.a.x : road.a.z;
      const hi = road.axis === 'x' ? road.b.x : road.b.z;
      const along = rng.range(lo + 20, hi - 20);
      if (crossings.some((c) => Math.abs(c - along) < 22)) continue;
      const side = rng.chance(0.5) ? 1 : -1;
      const off = side * (road.width / 2 - 1.3);
      // Facing the way traffic on that side of the road drives (right-hand traffic).
      const forward = road.axis === 'x' ? (side > 0 ? 0 : Math.PI) : side > 0 ? Math.PI / 2 : -Math.PI / 2;
      const pos = road.axis === 'x' ? { x: along, z: road.a.z + off } : { x: road.a.x - off, z: along };
      if (this.ctx.vehiclesNear(pos.x, pos.z, 6.5).length > 0) continue;
      if (state.world.landmarks.some((l) => Math.hypot(l.pos.x - pos.x, l.pos.z - pos.z) < 16)) continue;
      if (state.world.ramps.some((r) => Math.hypot(r.pos.x - pos.x, r.pos.z - pos.z) < 16)) continue;
      const model = CIVILIAN_MODELS[rng.int(0, CIVILIAN_MODELS.length - 1)]!;
      this.ctx.addVehicle(model, rng.pick(VEHICLE_COLORS), 'parked', pos, forward);
      this.ctx.reindex();
      placed++;
    }
  }
}

/** Idle (parked, abandoned) vehicles only simulate while they are still sliding or airborne. */
export function coastIdle(v: Vehicle, dt: number): void {
  if (speedOf(v) < 0.05 && v.airY === 0 && Math.abs(v.angVel) < 0.02) {
    v.vel.x = 0;
    v.vel.z = 0;
    v.angVel = 0;
    return;
  }
  stepVehicleDynamics(v, IDLE_INPUT, dt);
}
