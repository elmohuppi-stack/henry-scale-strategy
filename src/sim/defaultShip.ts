// Example ship: rectangular rooms on the square grid.
// Room polygons use whole-square coordinates (x, y), converted to lattice points (2x, 2y).

import { cellKey, centroid, EDGE_INDICES, edgeCells, edgeKey, edgeWorld, type Lattice, neighbor, parseCell, type Pt, squaresInPolygon } from './grid';
import { machineCells, MACHINES } from './machines';
import { CO2_NET_TYPES, O2_NET_TYPES } from './air';
import { Ship } from './ship';

/** Corner list in whole squares → lattice polygon. Corners and 45° diagonals through corners are allowed. */
function poly(pts: [number, number][]): Lattice[] {
  return pts.map(([x, y]) => [2 * x, 2 * y] as const);
}

/**
 * Room name → polygon. The corridor is called "c". Rooms differ in height and width, and the corners are
 * cut at 45° where the hull narrows (stern, bow) and where a room has a rounded or chamfered shape.
 */
export const DEFAULT_LAYOUT: Record<string, Lattice[]> = {
  c: poly([[0, 10], [56, 10], [56, 12], [0, 12]]),
  E: poly([[0, 12], [10, 12], [10, 22], [2, 22], [0, 20]]),
  R: poly([[10, 12], [22, 12], [22, 20], [20, 22], [12, 22], [10, 20]]),
  Y: poly([[22, 12], [28, 12], [28, 20], [22, 20]]),
  A: poly([[28, 12], [40, 12], [40, 20], [38, 22], [30, 22], [28, 20]]),
  Q: poly([[40, 12], [46, 12], [46, 20], [40, 20]]),
  S: poly([[46, 12], [56, 12], [56, 18], [54, 20], [46, 20]]),
  W: poly([[12, 4], [20, 4], [20, 10], [10, 10], [10, 6]]),
  // The hangar, with the hangar airlock (K) cut out of its outer corner (SM6 phase 11)
  H: poly([[23, 2], [28, 2], [28, 10], [20, 10], [20, 5], [23, 5]]),
  K: poly([[20, 2], [23, 2], [23, 5], [20, 5]]),
  F: poly([[28, 4], [38, 4], [40, 6], [40, 10], [28, 10]]),
  M: poly([[40, 4], [46, 4], [46, 8], [44, 10], [40, 10]]),
  L: poly([[46, 2], [54, 2], [56, 4], [56, 10], [46, 10]]),
  B: poly([[56, 6], [62, 6], [66, 10], [66, 14], [62, 18], [56, 18]]),
};

/** Room, machine type, count: what gets placed in the example ship. */
const ROOM_MACHINES: [string, string, number][] = [
  ['B', 'konsole', 2],
  ['S', 'sensor', 2],
  ['R', 'reaktor', 1],
  ['R', 'kuehler', 1],
  ['R', 'elektrolyse', 1],
  ['E', 'triebwerk', 2],
  ['Q', 'koje', 9],
  ['M', 'med', 2],
  ['L', 'labor', 3],
  ['W', 'geschuetz', 2],
  ['A', 'algentank', 4],
  ['F', 'hydro', 4],
  ['H', 'schmelzer', 2],
  ['Y', 'aufbereiter', 2],
  ['K', 'schleuse', 1],
  // Air hub: the tanks and the pump share a room (docs/Oxygen_overhaul_plan.md)
  ['Y', 'o2tank', 2],
  ['Y', 'co2tank', 2],
  ['Y', 'luftpumpe', 1],
  ['Y', 'terminal', 1],
];

export function createDefaultShip(): Ship {
  const label = new Map<string, string>();
  // Rooms are whole squares (overhaul step 5 prerequisite): every triangle of a square carries its room's name
  for (const [name, poly] of Object.entries(DEFAULT_LAYOUT)) {
    for (const [i, j] of squaresInPolygon(poly)) {
      for (let d = 0; d < 4; d++) {
        const k = cellKey(i, j, d);
        if (!label.has(k)) label.set(k, name);
      }
    }
  }
  const ship = new Ship();
  for (const k of label.keys()) ship.setFloor(k, true);

  // Walls between different rooms, doors to the corridor
  const toCorridor = new Map<string, { edge: string; x: number }[]>();
  for (const [k, name] of label) {
    const [i, j, d] = parseCell(k);
    for (const e of EDGE_INDICES) {
      const other = label.get(cellKey(...neighbor(i, j, d, e)));
      if (!other || other === name) continue;
      const edge = edgeKey(i, j, d, e);
      ship.setWall(edge, true);
      if (other === 'c') {
        const [a, b] = edgeWorld(edge);
        const list = toCorridor.get(name) ?? [];
        list.push({ edge, x: (a[0] + b[0]) / 2 + (a[1] + b[1]) * 0.001 });
        toCorridor.set(name, list);
      }
    }
  }
  for (const [name, list] of toCorridor) {
    list.sort((p, q) => p.x - q.x);
    const big = [...label.values()].filter((n) => n === name).length > 150;
    const picks = big ? [Math.floor(list.length * 0.3), Math.floor(list.length * 0.7)] : [list.length >> 1];
    for (const i of picks) ship.setDoor(list[i].edge, true);
  }

  // Machines: per room, cells sorted by distance from the room center, until the count is reached
  const airlock = hangarAirlock(ship, label);
  // Squares touching an airlock door stay free: a machine there would block the way through the door
  const doorSquares = new Set<string>();
  for (const e of [airlock.inner, airlock.outer]) for (const c of edgeCells(e)) doorSquares.add(squareKey(cellKey(...c)));
  for (const [name, type, count] of ROOM_MACHINES) {
    const cells = [...label].filter(([, n]) => n === name).map(([k]) => k);
    let sx = 0, sy = 0;
    for (const k of cells) { const [x, y] = centroid(...parseCell(k)); sx += x; sy += y; }
    const mx = sx / cells.length, my = sy / cells.length;
    const sorted = cells
      .map((k) => { const [x, y] = centroid(...parseCell(k)); return { k, d: Math.hypot(x - mx, y - my) }; })
      // Beds go on the outside of a room first, so the middle stays open for walking (2-square beds)
      .sort((a, b) => (type === 'koje' ? b.d - a.d : a.d - b.d));
    let placed = 0;
    for (const { k } of sorted) {
      if (placed >= count) break;
      // A bed is 1 × 2 squares: none of its squares may block a door
      if (machineCells(type, k).some((c) => doorSquares.has(squareKey(c)))) continue;
      if (ship.placeMachine(k, type)) {
        // A machine that walls part of the room off from its door would leave crew and pipes no way in: undo it
        if (roomStaysOpen(ship, label, name) && allReachable(ship)) placed++;
        else ship.removeMachineAt(k);
      }
    }
  }

  // Suit locker in the hangar, one square from the inner airlock door (not in front of it)
  placeLocker(ship, label, airlock.inner, doorSquares);
  // Emergency vent in the laboratory, against the outer hull (SM6 phase 10 test room)
  placeVent(ship, label, 'L');

  // Air vents: every room (corridor included) gets an O2 outlet and a CO2 intake. The algae center gets
  // an O2 intake and a CO2 inlet instead, so the algae take CO2 out of the room and put O2 into it.
  for (const name of Object.keys(DEFAULT_LAYOUT)) {
    // The hangar airlock has no vents of its own: its pump sets its pressure when it cycles (SM6 phase 11)
    if (name === 'K') continue;
    if (name === 'c') {
      // The corridor is two squares wide: its vents go at different places along it, so that they never block it
      ship.placeMachine(cellKey(14, 10, 0), 'o2auslass');
      ship.placeMachine(cellKey(42, 11, 0), 'co2ansaug');
      continue;
    }
    const vents = name === 'A' ? ['o2ansaug', 'co2einlass'] : ['o2auslass', 'co2ansaug'];
    for (const type of vents) placeNearCenter(ship, label, name, type);
  }
  // Connectors: only where a machine needs them. Power runs from the reactor to every other machine as
  // one tree of cables; oxygen runs from the first algae tank to every other tank and every outlet.
  const reactor = [...ship.machines].find(([, t]) => t === 'reaktor')?.[0];
  if (reactor) {
    routeLayer(ship, 'cable', reactor, new Set());
    addPowerRings(ship, reactor);
  }
  const pump = [...ship.machines].find(([, t]) => t === 'luftpumpe')?.[0];
  if (pump) {
    routeLayer(ship, 'o2pipe', pump, new Set());
    routeLayer(ship, 'co2pipe', pump, new Set());
  }
  return ship;
}

/** The square a triangle belongs to: the key of its first two coordinates. */
/**
 * True when the free floor of a room is one piece and touches its door(s), so that crew can walk from the door to
 * every free square of the room, and pipes can leave the room (SM6 phase 12: the air pump was walled in).
 */
/** Every machine with a footprint can be reached, so a later placement cannot wall in an earlier bed. */
function allReachable(ship: Ship): boolean {
  for (const m of ship.machineList()) {
    if (MACHINES[m.type]?.footprint && !machineReachable(ship, m.type, m.anchor)) return false;
  }
  return true;
}

/** A machine can be reached: some triangle of its footprint has an open side to a free triangle outside the footprint. */
function machineReachable(ship: Ship, type: string, anchor: string): boolean {
  const cells = machineCells(type, anchor);
  const own = new Set(cells);
  const occ = ship.derive().occ;
  for (const c of cells) {
    const [i, j, d] = parseCell(c);
    for (const e of EDGE_INDICES) {
      const n = cellKey(...neighbor(i, j, d, e));
      if (own.has(n) || !ship.floor.has(n) || occ.has(n)) continue;
      if (ship.walls.has(edgeKey(i, j, d, e))) continue;
      return true;
    }
  }
  return false;
}

function roomStaysOpen(ship: Ship, label: Map<string, string>, name: string): boolean {
  const occ = ship.derive().occ;
  const free = new Set<string>();
  for (const [k, n] of label) if (n === name && ship.floor.has(k) && !occ.has(k)) free.add(k);
  if (free.size === 0) return true;
  const doorCells = [...ship.doors].flatMap((e) => edgeCells(e).map((c) => cellKey(...c)))
    .filter((k) => label.get(k) === name);
  const entries = doorCells.filter((k) => free.has(k));
  if (doorCells.length && entries.length === 0) return false;
  const start = entries[0] ?? free.values().next().value as string;
  const seen = new Set<string>([start]);
  const queue = [start];
  for (let h = 0; h < queue.length; h++) {
    const [i, j, d] = parseCell(queue[h]);
    for (const e of EDGE_INDICES) {
      if (ship.walls.has(edgeKey(i, j, d, e))) continue;
      const n = cellKey(...neighbor(i, j, d, e));
      if (!free.has(n) || seen.has(n)) continue;
      seen.add(n);
      queue.push(n);
    }
  }
  return seen.size === free.size;
}

function squareKey(cell: string): string {
  const [i, j] = parseCell(cell);
  return `${i},${j}`;
}

/** Midpoint of an edge in world coordinates. */
function edgeMid(edge: string): Pt {
  const [a, b] = edgeWorld(edge);
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/**
 * The hangar airlock (SM6 phase 11): an inner door between the airlock room K and the hangar H, and an outer door on
 * the hull of K. Each is the middle edge of its kind.
 */
function hangarAirlock(ship: Ship, label: Map<string, string>): { inner: string; outer: string } {
  const kCells = [...label].filter(([, n]) => n === 'K').map(([k]) => k);
  const inner: string[] = [];
  const outer: string[] = [];
  for (const k of kCells) {
    const [i, j, d] = parseCell(k);
    for (const e of EDGE_INDICES) {
      const edge = edgeKey(i, j, d, e);
      const other = label.get(cellKey(...neighbor(i, j, d, e)));
      if (other === 'H') inner.push(edge);
      else if (!other) outer.push(edge);
    }
  }
  const pick = (list: string[]): string => {
    const sorted = [...list].sort((p, q) => edgeMid(p)[0] - edgeMid(q)[0] || edgeMid(p)[1] - edgeMid(q)[1]);
    return sorted[sorted.length >> 1];
  };
  const innerEdge = pick(inner);
  // The outer door goes on the top edge of the airlock (lowest y), where the hull is
  const top = Math.min(...outer.map((e) => edgeMid(e)[1]));
  const outerEdge = pick(outer.filter((e) => Math.abs(edgeMid(e)[1] - top) < 1e-6));
  if (!ship.setAirlockDoor(innerEdge, true) || !ship.setAirlockDoor(outerEdge, true)) throw new Error('hangar airlock: no door');
  return { inner: innerEdge, outer: outerEdge };
}

/** Places the hangar suit locker on a hangar square two steps from the inner airlock door (not in front of it). */
function placeLocker(ship: Ship, label: Map<string, string>, innerEdge: string, doorSquares: Set<string>): void {
  const p = edgeCells(innerEdge).find((c) => label.get(cellKey(...c)) === 'H')!;
  const door = cellKey(...p);
  const near = new Set<string>(doorSquares);
  const [i, j, d] = parseCell(door);
  for (const e of EDGE_INDICES) near.add(squareKey(cellKey(...neighbor(i, j, d, e))));
  const [dx, dy] = centroid(...parseCell(door));
  const cells = [...label].filter(([, n]) => n === 'H').map(([k]) => k).filter((k) => !near.has(squareKey(k)));
  cells.sort((a, b) => {
    const [ax, ay] = centroid(...parseCell(a));
    const [bx, by] = centroid(...parseCell(b));
    return Math.hypot(ax - dx, ay - dy) - Math.hypot(bx - dx, by - dy);
  });
  for (const k of cells) if (ship.placeMachine(k, 'anzugspind')) return;
}

/** Places an emergency vent on the square of a room nearest its center that stands against the outer hull. */
function placeVent(ship: Ship, label: Map<string, string>, name: string): void {
  const cells = [...label].filter(([, n]) => n === name).map(([k]) => k);
  let sx = 0, sy = 0;
  for (const k of cells) { const [x, y] = centroid(...parseCell(k)); sx += x; sy += y; }
  const mx = sx / cells.length, my = sy / cells.length;
  const sorted = cells
    .map((k) => { const [x, y] = centroid(...parseCell(k)); return { k, d: Math.hypot(x - mx, y - my) }; })
    .sort((p, q) => p.d - q.d);
  for (const { k } of sorted) if (ship.placeMachine(k, 'notventil')) return;
}

/** Places a machine on the free square of a room nearest to the room's center (no-op when none fits). */
function placeNearCenter(ship: Ship, label: Map<string, string>, name: string, type: string): void {
  const cells = [...label].filter(([, n]) => n === name).map(([k]) => k);
  let sx = 0, sy = 0;
  for (const k of cells) { const [x, y] = centroid(...parseCell(k)); sx += x; sy += y; }
  const mx = sx / cells.length, my = sy / cells.length;
  const sorted = cells
    .map((k) => { const [x, y] = centroid(...parseCell(k)); return { k, d: Math.hypot(x - mx, y - my) }; })
    .sort((p, q) => p.d - q.d);
  for (const { k } of sorted) if (!nextToDoor(ship, k) && ship.placeMachine(k, type)) break;
}

/** True when a square has an edge with a door: a machine there would block the way through the door for cables and pipes. */
function nextToDoor(ship: Ship, cell: string): boolean {
  const [i, j] = parseCell(cell);
  for (let d = 0; d < 4; d++) {
    for (const e of EDGE_INDICES) if (ship.doors.has(edgeKey(i, j, d, e))) return true;
  }
  return false;
}

/**
 * Power rings (SM6 phase 12). A cable whose loss would cut machines off the reactor gets a bypass: a shortest path of free
 * floor from the reactor side around it to the far side, laid as cables. A cut then leaves the far side powered through the
 * bypass. Repeats until no cable is critical or no bypass fits (at most MAX_BYPASS cells). Returns the bypasses laid.
 */
const MAX_BYPASS = 14;
function addPowerRings(ship: Ship, reactorAnchor: string): number {
  let laid = 0;
  const skipped = new Set<string>();
  const occ = ship.derive().occ; // machine footprints only: cables do not change it
  for (let round = 0; round < 60; round++) {
    const machineCellsAll = new Set<string>();
    for (const [a, t] of ship.machines) for (const k of machineCells(t, a)) machineCellsAll.add(k);
    const power = new Set<string>([...ship.cables, ...machineCellsAll]);
    const rootCells = machineCells(ship.machines.get(reactorAnchor)!, reactorAnchor);
    const reach = (without: string | null): Set<string> => {
      const seen = new Set<string>();
      const q: string[] = [];
      for (const k of rootCells) if (k !== without && power.has(k)) { seen.add(k); q.push(k); }
      for (let h = 0; h < q.length; h++) {
        const [i, j, d] = parseCell(q[h]);
        for (const e of EDGE_INDICES) {
          const n = cellKey(...neighbor(i, j, d, e));
          if (n === without || seen.has(n) || !power.has(n)) continue;
          seen.add(n); q.push(n);
        }
      }
      return seen;
    };
    // The most critical cable: the one whose loss strands the most machines. One depth-first search finds every
    // cut point at once (Tarjan): a cable u is critical when a child subtree hangs on it and holds machines.
    const machineAt = new Map<string, string>();
    for (const [a, t] of ship.machines) if (a !== reactorAnchor) for (const k of machineCells(t, a)) machineAt.set(k, a);
    const disc = new Map<string, number>();
    const low = new Map<string, number>();
    const subtree = new Map<string, Set<string>>();
    let clock = 0;
    let worst: string | null = null;
    let worstLost = 0;
    const dfs = (u: string, parent: string | null): void => {
      disc.set(u, clock); low.set(u, clock); clock++;
      const own = machineAt.get(u);
      subtree.set(u, new Set(own ? [own] : []));
      const [i, j, d] = parseCell(u);
      for (const e of EDGE_INDICES) {
        const v = cellKey(...neighbor(i, j, d, e));
        if (!power.has(v) || v === parent) continue;
        if (disc.has(v)) { low.set(u, Math.min(low.get(u)!, disc.get(v)!)); continue; }
        dfs(v, u);
        low.set(u, Math.min(low.get(u)!, low.get(v)!));
        for (const a of subtree.get(v)!) subtree.get(u)!.add(a);
        if (parent !== null && low.get(v)! >= disc.get(u)! && ship.cables.has(u) && !skipped.has(u)) {
          const lost = [...subtree.get(v)!].filter((a) => a !== reactorAnchor).length;
          if (lost > worstLost) { worstLost = lost; worst = u; }
        }
      }
    };
    for (const k of rootCells) if (!disc.has(k)) dfs(k, null);
    if (!worst) break;
    const near = reach(worst);
    const far = new Set<string>([...power].filter((k) => !near.has(k) && k !== worst));
    const free = (k: string): boolean => ship.floor.has(k) && !occ.has(k) && !ship.cables.has(k);
    // Multi-source BFS from free cells beside the near side, to free cells beside the far side
    const prev = new Map<string, string | null>();
    const q: string[] = [];
    const isFar = new Set<string>();
    for (const k of far) {
      const [i, j, d] = parseCell(k);
      for (const e of EDGE_INDICES) { const n = cellKey(...neighbor(i, j, d, e)); if (free(n)) isFar.add(n); }
    }
    for (const k of near) {
      if (k === worst) continue;
      const [i, j, d] = parseCell(k);
      for (const e of EDGE_INDICES) {
        const n = cellKey(...neighbor(i, j, d, e));
        if (free(n) && !prev.has(n) && !ship.walls.has(edgeKey(i, j, d, e))) { prev.set(n, null); q.push(n); }
      }
    }
    let goal: string | null = null;
    const depth = new Map<string, number>();
    for (const n of q) depth.set(n, 0);
    for (let h = 0; h < q.length && !goal; h++) {
      const c = q[h];
      if (depth.get(c)! > MAX_BYPASS) break;
      if (isFar.has(c)) { goal = c; break; }
      const [i, j, d] = parseCell(c);
      for (const e of EDGE_INDICES) {
        if (ship.walls.has(edgeKey(i, j, d, e))) continue;
        const n = cellKey(...neighbor(i, j, d, e));
        if (prev.has(n) || !free(n)) continue;
        prev.set(n, c); depth.set(n, depth.get(c)! + 1); q.push(n);
      }
    }
    if (!goal) { skipped.add(worst); continue; }
    for (let c: string | null = goal; c !== null; c = prev.get(c) ?? null) { ship.setCable(c, true); laid++; }
  }
  return laid;
}

type Layer = 'cable' | 'o2pipe' | 'co2pipe';

/** Which machines conduct a layer: every machine for power; the machines of each gas network for their pipes. */
function conducts(layer: Layer, type: string): boolean {
  if (layer === 'cable') return true;
  return layer === 'o2pipe' ? O2_NET_TYPES.has(type) : CO2_NET_TYPES.has(type);
}

/**
 * Connects the conducting machines to one network by laying a shortest path of the layer from the
 * network to each machine: a tree, one path per machine. Paths run over free floor triangles that are
 * not in `avoid`, never through machine footprints or walls. A machine only joins the network through
 * its own cells touching the network, so a second network built with `avoid` = the first network's
 * cables shares no cable with it.
 */
function routeLayer(ship: Ship, layer: Layer, startAnchor: string, avoid: Set<string>): void {
  const occ = ship.derive().occ;
  const net = new Set<string>(machineCells(ship.machines.get(startAnchor)!, startAnchor));
  const pending = new Map<string, string[]>();
  for (const [a, t] of ship.machines) {
    if (a !== startAnchor && conducts(layer, t)) pending.set(a, machineCells(t, a));
  }
  const free = (k: string): boolean => ship.floor.has(k) && !occ.has(k) && !avoid.has(k);
  const place = (k: string): void => {
    if (layer === 'cable') ship.setCable(k, true);
    else if (layer === 'o2pipe') ship.setPipe(k, true);
    else ship.setCo2Pipe(k, true);
  };
  const touches = (cells: string[]): boolean => cells.some((k) => {
    const [i, j, d] = parseCell(k);
    return EDGE_INDICES.some((e) => net.has(cellKey(...neighbor(i, j, d, e))));
  });

  for (;;) {
    for (const [a, cells] of pending) {
      if (!touches(cells)) continue;
      for (const k of cells) net.add(k);
      pending.delete(a);
    }
    if (!pending.size) return;

    // Breadth-first search from the network over free triangles
    const dist = new Map<string, number>();
    const parent = new Map<string, string>();
    const queue: string[] = [];
    for (const k of net) { dist.set(k, 0); queue.push(k); }
    for (let h = 0; h < queue.length; h++) {
      const k = queue[h];
      const [i, j, d] = parseCell(k);
      for (const e of EDGE_INDICES) {
        if (ship.walls.has(edgeKey(i, j, d, e))) continue;
        const n = cellKey(...neighbor(i, j, d, e));
        if (dist.has(n) || !free(n)) continue;
        dist.set(n, dist.get(k)! + 1);
        parent.set(n, k);
        queue.push(n);
      }
    }

    // For each pending machine, its free neighbor closest to the network
    const cands: { anchor: string; cell: string; d: number }[] = [];
    for (const [a, cells] of pending) {
      let best: { anchor: string; cell: string; d: number } | null = null;
      for (const k of cells) {
        const [i, j, d] = parseCell(k);
        for (const e of EDGE_INDICES) {
          const n = cellKey(...neighbor(i, j, d, e));
          const nd = dist.get(n);
          if (nd !== undefined && nd > 0 && (!best || nd < best.d)) best = { anchor: a, cell: n, d: nd };
        }
      }
      if (best) cands.push(best);
    }
    if (!cands.length) return; // the rest cannot be reached on this layer

    // Shortest first. Every path follows the same search tree, which stays valid while the network grows,
    // so one search serves all paths of this round.
    cands.sort((x, y) => x.d - y.d);
    for (const c of cands) {
      if (!pending.has(c.anchor)) continue;
      if (!touches(pending.get(c.anchor)!)) {
        for (let cur = c.cell; dist.get(cur)! > 0; cur = parent.get(cur)!) {
          place(cur);
          net.add(cur);
        }
      }
      for (const k of pending.get(c.anchor)!) net.add(k);
      pending.delete(c.anchor);
    }
  }
}

/** Center of the example ship (for the camera). */
export function defaultShipCenter(): [number, number] {
  return [33, 12];
}
