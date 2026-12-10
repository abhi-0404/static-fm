/**
 * Road graph and routing. Roads are axis-aligned segments, so the graph is built from their crossings and end points.
 * Used by traffic, police, bots, the autopilot and (later) the GPS / minimap.
 */
import type { Road, Vec2, WorldMap } from './types';
import { dist } from './math';

export interface NavEdge {
  to: number;
  cost: number;
  /** Index into world.roads (road ids equal their index). */
  roadId: number;
}

export interface NavGraph {
  nodes: Vec2[];
  adj: NavEdge[][];
  /** Node ids on each road, sorted along the road. */
  roadNodes: number[][];
}

export interface RoadHit {
  point: Vec2;
  road: Road;
  /** Distance from the query point to `point`. */
  dist: number;
}

/** Crossing points of perpendicular roads, de-duplicated, in a stable order (this defines "ix:N"). */
export function computeIntersections(roads: readonly Road[]): Vec2[] {
  const out: Vec2[] = [];
  const seen = new Set<string>();
  for (const v of roads) {
    if (v.axis !== 'z') continue;
    for (const h of roads) {
      if (h.axis !== 'x') continue;
      const x = v.a.x;
      const z = h.a.z;
      if (x < Math.min(h.a.x, h.b.x) || x > Math.max(h.a.x, h.b.x)) continue;
      if (z < Math.min(v.a.z, v.b.z) || z > Math.max(v.a.z, v.b.z)) continue;
      const key = `${x},${z}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ x, z });
    }
  }
  return out;
}

const graphCache = new WeakMap<WorldMap, NavGraph>();

/** Build (and cache per world) the navigation graph. */
export function getNavGraph(world: WorldMap): NavGraph {
  const cached = graphCache.get(world);
  if (cached) return cached;
  const nodes: Vec2[] = [];
  const index = new Map<string, number>();
  const nodeAt = (p: Vec2): number => {
    const key = `${p.x},${p.z}`;
    let i = index.get(key);
    if (i === undefined) {
      i = nodes.length;
      nodes.push({ x: p.x, z: p.z });
      index.set(key, i);
    }
    return i;
  };
  const crossings = computeIntersections(world.roads);
  const roadNodes = world.roads.map((road) => {
    const ids = new Set<number>([nodeAt(road.a), nodeAt(road.b)]);
    for (const c of crossings) if (onRoad(road, c)) ids.add(nodeAt(c));
    const key = (i: number): number => (road.axis === 'x' ? nodes[i]!.x : nodes[i]!.z);
    return [...ids].sort((p, q) => key(p) - key(q));
  });
  const adj: NavEdge[][] = nodes.map(() => []);
  roadNodes.forEach((ids, roadId) => {
    for (let k = 0; k + 1 < ids.length; k++) {
      const a = ids[k]!;
      const b = ids[k + 1]!;
      const cost = dist(nodes[a]!, nodes[b]!);
      adj[a]!.push({ to: b, cost, roadId });
      adj[b]!.push({ to: a, cost, roadId });
    }
  });
  const graph: NavGraph = { nodes, adj, roadNodes };
  graphCache.set(world, graph);
  return graph;
}

function onRoad(road: Road, p: Vec2): boolean {
  if (road.axis === 'x') {
    return p.z === road.a.z && p.x >= Math.min(road.a.x, road.b.x) && p.x <= Math.max(road.a.x, road.b.x);
  }
  return p.x === road.a.x && p.z >= Math.min(road.a.z, road.b.z) && p.z <= Math.max(road.a.z, road.b.z);
}

/** Closest point on any road centre line, with the road it lies on. */
export function snapToRoad(world: WorldMap, p: Vec2): RoadHit {
  let best: RoadHit | null = null;
  for (const road of world.roads) {
    const point =
      road.axis === 'x'
        ? { x: clampTo(p.x, road.a.x, road.b.x), z: road.a.z }
        : { x: road.a.x, z: clampTo(p.z, road.a.z, road.b.z) };
    const d = dist(p, point);
    if (!best || d < best.dist) best = { point, road, dist: d };
  }
  return best!;
}

export function nearestRoadPoint(world: WorldMap, p: Vec2): Vec2 {
  return snapToRoad(world, p).point;
}

/** Name of the street nearest to a point (always defined, so HUD and events never show a blank). */
export function streetNameAt(world: WorldMap, p: Vec2): string {
  return snapToRoad(world, p).road.name;
}

function clampTo(v: number, a: number, b: number): number {
  return Math.min(Math.max(v, Math.min(a, b)), Math.max(a, b));
}

/** The nodes immediately before and after a snapped point along its road (equal when it sits on a node). */
function bracket(graph: NavGraph, hit: RoadHit): [number, number] {
  const ids = graph.roadNodes[hit.road.id]!;
  const coord = hit.road.axis === 'x' ? hit.point.x : hit.point.z;
  const key = (i: number): number => (hit.road.axis === 'x' ? graph.nodes[i]!.x : graph.nodes[i]!.z);
  let lo = ids[0]!;
  let hi = ids[ids.length - 1]!;
  for (const id of ids) {
    if (key(id) <= coord) lo = id;
  }
  for (let k = ids.length - 1; k >= 0; k--) {
    if (key(ids[k]!) >= coord) hi = ids[k]!;
  }
  return [lo, hi];
}

/**
 * A* route over the road graph. Both ends are snapped onto the nearest road.
 * Returns waypoints from the snapped start to the snapped goal, or [] if the goal is unreachable.
 */
export function findRoute(world: WorldMap, from: Vec2, to: Vec2): Vec2[] {
  const graph = getNavGraph(world);
  const s = snapToRoad(world, from);
  const t = snapToRoad(world, to);
  const [s0, s1] = bracket(graph, s);
  const [t0, t1] = bracket(graph, t);
  if (s.road.id === t.road.id && s0 === t0 && s1 === t1) return [s.point, t.point];

  const n = graph.nodes.length;
  const g = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const open = new Set<number>();
  for (const id of new Set([s0, s1])) {
    g[id] = dist(s.point, graph.nodes[id]!);
    open.add(id);
  }
  const goalCost = new Map<number, number>();
  for (const id of new Set([t0, t1])) goalCost.set(id, dist(t.point, graph.nodes[id]!));
  const h = (id: number): number => dist(graph.nodes[id]!, t.point);

  let bestTotal = Infinity;
  let bestGoal = -1;
  while (open.size > 0) {
    let cur = -1;
    let curF = Infinity;
    for (const id of open) {
      const f = g[id]! + h(id);
      if (f < curF) {
        curF = f;
        cur = id;
      }
    }
    if (curF >= bestTotal) break;
    open.delete(cur);
    closed[cur] = 1;
    const gc = goalCost.get(cur);
    if (gc !== undefined && g[cur]! + gc < bestTotal) {
      bestTotal = g[cur]! + gc;
      bestGoal = cur;
    }
    for (const e of graph.adj[cur]!) {
      if (closed[e.to]) continue;
      const cand = g[cur]! + e.cost;
      if (cand < g[e.to]!) {
        g[e.to] = cand;
        prev[e.to] = cur;
        open.add(e.to);
      }
    }
  }
  if (bestGoal < 0) return [];
  const path: Vec2[] = [t.point];
  for (let id = bestGoal; id !== -1; id = prev[id]!) path.push(graph.nodes[id]!);
  path.push(s.point);
  return path.reverse();
}

/** A point on the pavement beside the road nearest to `p`, on the side `p` already lies on. */
export function sidewalkNear(world: WorldMap, p: Vec2): Vec2 {
  const hit = snapToRoad(world, p);
  const side = (hit.road.axis === 'z' ? p.x - hit.point.x : p.z - hit.point.z) >= 0 ? 1 : -1;
  const off = side * (hit.road.width / 2 + 2.2);
  return hit.road.axis === 'z' ? { x: hit.point.x + off, z: hit.point.z } : { x: hit.point.x, z: hit.point.z + off };
}
