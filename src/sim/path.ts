// Pathfinding for crew over floor triangles. A* from triangle to triangle.
// A triangle can be entered from a neighbor across an edge, unless that edge is a wall or a closed door,
// and unless the triangle is covered by a machine (except the goal machine, which can be walked on in full).

import { cellKey, centroid, EDGE_INDICES, edgeKey, neighbor, parseCell, type Pt } from './grid';
import { AIRLOCK_PATH_COST } from './constants';
import type { Ship } from './ship';

/** Gas that moves when someone passes a pressure-closed door (SM6 phase 5). `from` and `to` are triangles; rooms and direction are resolved when applied. */
export interface Gulp {
  /** The crew member who passed the door (for the log) */
  name?: string;
  edge: string;
  from: string;
  to: string;
}

export interface Walkable {
  /** Door edges that are closed right now (pressure difference) */
  closedDoors: Set<string>;
  /** Machine footprints: triangle → machine anchor */
  occ: Map<string, string>;
  /** The goal machine (anchor) may be walked on in full, for example a bunk */
  goalAnchor?: string;
  /** Triangles in unsafe air (total pressure below LOW_PRESSURE_KPA). Without it, only closed doors matter. */
  unsafe?: Set<string>;
  /** The crew member wears a working suit: may enter unsafe air, and may pass closed doors both ways */
  suited?: boolean;
  /** × walking speed and × work speed of the worn gear (equipment framework E1) */
  walkFactor?: number;
  workFactor?: number;
  /** Gulps made by passing closed doors during this step */
  gulps?: Gulp[];
  /** Airlock doors (SM6 phase 7): a closed one is passable only when passAirlock is set (path search) */
  airlock?: Set<string>;
  /** Triangles on fire above the avoid level (SM6 phase 10): crew don't step onto them, unless they stand on one */
  avoid?: Set<string>;
  passAirlock?: boolean;
  /** Door edges of airlocks held sealed (SM6 phase 7): no path crosses them */
  held?: Set<string>;
  /** The next step is a closed airlock door: the crew member waits there and asks for it */
  onAirlock?: (edge: string) => void;
}

const centers = new Map<string, Pt>();
function center(k: string): Pt {
  let c = centers.get(k);
  if (!c) { c = centroid(...parseCell(k)); centers.set(k, c); }
  return c;
}

/** Can a crew member step from triangle `a` to its neighbor `b` across edge `edge`? */
export function canStep(ship: Ship, a: string, b: string, edge: string, w: Walkable): boolean {
  if (!ship.floor.has(b)) return false;
  if (ship.walls.has(edge)) return false;
  if (w.held?.has(edge)) return false;
  const occupant = w.occ.get(b);
  // Inside a machine footprint (a bunk covers the whole square) the crew may walk out through it
  const inside = w.occ.get(a);
  if (occupant !== undefined && occupant !== w.goalAnchor && occupant !== inside) return false;
  if (a === b) return false;
  if (w.avoid?.has(b) && !w.avoid.has(a)) return false;
  const airlockShut = w.airlock?.has(edge) === true && w.closedDoors.has(edge);
  if (airlockShut && !w.passAirlock) return false;
  if (!w.unsafe) return airlockShut || !w.closedDoors.has(edge);
  const ua = w.unsafe.has(a);
  const ub = w.unsafe.has(b);
  if (w.closedDoors.has(edge) && !airlockShut) {
    // A pressure-closed door: a suited crew member passes both ways (with a gulp); otherwise only escape
    // from unsafe air to safe air
    return w.suited === true || (ua && !ub);
  }
  // Unsuited crew may not enter unsafe air from safe air
  if (!w.suited && ub && !ua) return false;
  return true;
}

/** Neighbors of triangle `k` a crew member can step to, with the edge crossed to reach each. */
export function stepEdges(ship: Ship, k: string, w: Walkable): [string, string][] {
  const [i, j, d] = parseCell(k);
  const out: [string, string][] = [];
  for (const e of EDGE_INDICES) {
    const n = cellKey(...neighbor(i, j, d, e));
    const edge = edgeKey(i, j, d, e);
    if (canStep(ship, k, n, edge, w)) out.push([n, edge]);
  }
  return out;
}

/** Neighbors of triangle `k` a crew member can step to. */
export function steps(ship: Ship, k: string, w: Walkable): string[] {
  return stepEdges(ship, k, w).map(([n]) => n);
}

/** Binary heap of [priority, node] pairs. */
class Heap {
  private a: [number, string][] = [];
  get size(): number { return this.a.length; }
  push(item: [number, string]): void {
    const a = this.a;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): [number, string] | undefined {
    const a = this.a;
    if (!a.length) return undefined;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

/** Walks back from `end` through `came` and returns the path without the start. */
function rebuild(came: Map<string, string>, end: string): string[] {
  const path = [end];
  let cur = end;
  while (came.has(cur)) {
    cur = came.get(cur)!;
    path.push(cur);
  }
  path.pop(); // the start
  return path.reverse();
}

/**
 * Shortest walk from `from` to `goal` (A*). Returns the triangles to walk through, ending with the goal;
 * an empty array if the start is the goal; null if there is no way.
 */
export function findPath(ship: Ship, from: string, goal: string, walk: Walkable, maxNodes = 20000): string[] | null {
  if (from === goal) return [];
  const w: Walkable = { ...walk, goalAnchor: walk.occ.get(goal) };
  const gScore = new Map<string, number>([[from, 0]]);
  const came = new Map<string, string>();
  const open = new Heap();
  const [gx, gy] = center(goal);
  const h = (k: string): number => { const [x, y] = center(k); return Math.hypot(x - gx, y - gy); };
  open.push([h(from), from]);
  const closed = new Set<string>();
  let expanded = 0;
  while (open.size) {
    const [, cur] = open.pop()!;
    if (closed.has(cur)) continue;
    if (cur === goal) return rebuild(came, cur);
    closed.add(cur);
    if (++expanded > maxNodes) return null;
    const g = gScore.get(cur)!;
    const [cx, cy] = center(cur);
    for (const [n, edge] of stepEdges(ship, cur, w)) {
      if (closed.has(n)) continue;
      const [nx, ny] = center(n);
      // Passing an airlock door costs extra, so the path avoids airlocks when it can (SM6 phase 7)
      const ng = g + Math.hypot(nx - cx, ny - cy) + (w.airlock?.has(edge) ? AIRLOCK_PATH_COST : 0);
      if (ng < (gScore.get(n) ?? Infinity)) {
        gScore.set(n, ng);
        came.set(n, cur);
        open.push([ng + h(n), n]);
      }
    }
  }
  return null;
}

/**
 * Shortest walk from `from` to the nearest triangle that satisfies `isGoal` (breadth-first).
 * Returns the path ending with that triangle, [] if `from` already satisfies it, or null.
 */
export function findNearest(ship: Ship, from: string, isGoal: (k: string) => boolean, w: Walkable, maxNodes = 20000): string[] | null {
  if (isGoal(from)) return [];
  const came = new Map<string, string>();
  const seen = new Set<string>([from]);
  const queue = [from];
  for (let h = 0; h < queue.length && h < maxNodes; h++) {
    const cur = queue[h];
    for (const n of steps(ship, cur, w)) {
      if (seen.has(n)) continue;
      seen.add(n);
      came.set(n, cur);
      if (isGoal(n)) return rebuild(came, n);
      queue.push(n);
    }
  }
  return null;
}
