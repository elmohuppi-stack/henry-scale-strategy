// Ship model: floor triangles, walls, doors, machines, cables and pipes on the square grid
// (each square split into four triangles, see grid.ts). Cells are keys "i,j,d".
// Rules:
//  - Hull = every edge with floor on exactly one side. Its plating (the hull set) is stored and follows the floor;
//    an outer edge without plating is open to space.
//  - Walls and doors only exist on interior edges (floor on both sides),
//    and never inside the footprint of one machine.
//  - Rooms = connected floor triangles, separated by walls and doors.
//  - Machines cover whole squares and lie entirely on floor, in the same room, without overlap.
//  - Room type = type of the most common machine in the room ("Empty" if there is none).
//  - Cables (power) and pipes (oxygen) lie on floor triangles.

import { cellEdges, cellKey, edgeCells, edgeKey, neighbor, parseCell, squareAnchor, squareKey, subTiles, EDGE_INDICES } from './grid';
import { MACHINES, machineCells, type MachineState } from './machines';
import { migrateConditions, newMember, type CrewRoster, type CrewMember, type Corpse } from './crew';
import type { LogEntry } from './log';
import type { Job } from './jobs';
import { type Order, orderId, readOrder } from './orders';

import { loadScenario } from './scenario';
import { EVA_SET, equip, ITEMS, type Item } from './items';
import { EVA_O2, DAY_SECONDS, O2_PER_PERSON_DAY } from './constants';

export const SHIP_FORMAT = 'raumschiff-dreieck';
/** Version 7 adds the crew and corpses. Version 8 adds jobs, contamination, crew skills, genes and traits. Version 9 adds planned construction (orders). Version 10 adds the CO2 pipes. Version 11 adds the log. Version 12 adds the hull plating. Version 13 adds machine condition and culture. Version 14 adds injury causes. */
export const SHIP_VERSION = 21;
/**
 * Older saves that still load. Version 5 had vents: each one becomes an oxygen outlet on load.
 * Versions 4 to 6 have no crew: a new crew is spawned on the bunks.
 */
const LOADABLE_VERSIONS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];

/** Machine in the save format: [anchor, type, facing 0–7, state] */
export type MachineRecord = [string, string, number, MachineState];

export interface ShipData {
  format: typeof SHIP_FORMAT;
  version: typeof SHIP_VERSION;
  floor: string[];
  walls: string[];
  doors: string[];
  machines?: MachineRecord[];
  cables?: string[];
  /** Oxygen pipes (version 10: the O2 network; older saves: the only pipes) */
  pipes?: string[];
  /** Version 10: CO2 pipes (absent in older saves) */
  co2Pipes?: string[];
  brokenCables?: string[];
  /** Version 5 only: vents, loaded as oxygen outlets */
  vents?: string[];
  /** Version 7: the crew and the corpses (absent in older saves) */
  crew?: CrewMember[];
  /** Version 11: the ship log */
  log?: LogEntry[];
  corpses?: Corpse[];
  /** Version 8: jobs, contamination and counts (absent in version 7 saves) */
  jobs?: Job[];
  contamination?: Record<string, number>;
  stats?: { buried: number; jettisoned: number };
  /** Version 9: planned construction (absent in older saves) */
  orders?: Order[];
  /** Version 12: plated outer edges (older saves: every outer edge is plated) */
  hull?: string[];
  /** Version 13: machine condition and culture, only the values below 1 (older saves: all 1) */
  condition?: [string, number][];
  culture?: [string, number][];
  /** Version 15: the suits held in each suit locker (anchor → O2 per suit). Version 21 replaces it with items and storage. */
  lockers?: Record<string, number[]>;
  /** Version 21: every item by uid, and the uids held in each storage machine (equipment framework E1) */
  items?: Record<string, Item>;
  storage?: Record<string, number[]>;
  /** Version 16: the airlock doors */
  airlockDoors?: string[];
  /** Version 19: rooms sealed by the captain, emergency vents set open (SM6 phase 10) */
  sealedRooms?: string[];
  ventOpen?: string[];
  /** Version 19: fire in the crew roster is saved with the ship (absent: no fire) */
  fire?: Record<string, number>;
  scorch?: Record<string, number>;
  /** Version 17: the fill target of each electrolyser */
  electroTarget?: [string, number][];
  /** Version 18: the event director (absent: disabled, see loadDirector) */
  director?: DirectorState;
  /** Version 20: the scenario (survive or build); absent in older saves */
  scenario?: unknown;
}

export interface Room {
  id: number;
  cells: string[];
  doors: string[];
  /** Stable key (smallest cell) */
  anchor: string;
  /** Anchor keys of the machines in this room */
  machines: string[];
  /** Room type from the machines, "Empty" without a machine */
  type: string;
  /** Outer edges of the room without plating: open to space */
  open: string[];
}

export interface MachineInst {
  anchor: string;
  type: string;
  cells: string[];
  state: MachineState;
  /** Facing 0–7, 45° per step, matches LATTICE_DIRS */
  facing: number;
}

import { loadDirector, type DirectorState } from './events';

export type EdgeKind = 'empty' | 'hull' | 'open' | 'wall' | 'door' | 'airlock';

interface Derived {
  rooms: Room[];
  byCell: Map<string, number>;
  occ: Map<string, string>;
  list: MachineInst[];
  /** Outer edges without plating, all rooms */
  open: string[];
}

export class Ship {
  readonly floor = new Set<string>();
  readonly walls = new Set<string>();
  readonly doors = new Set<string>();
  /** Airlock doors (SM6 phase 7): on interior edges (replacing a wall or door) or on outer edges (replacing plating) */
  readonly airlockDoors = new Set<string>();
  /** Rooms whose doors the captain has sealed (by room anchor) */
  readonly sealedRooms = new Set<string>();
  /** Emergency vents set open (by machine anchor) */
  readonly ventOpen = new Set<string>();
  /** Fill target per electrolyser, by anchor (SM6 phase 8); missing means ELECTRO_FILL_TARGET */
  readonly electroTarget = new Map<string, number>();
  /** Plated outer edges. Every member is an edge with floor on exactly one side (see setFloor). */
  readonly hull = new Set<string>();
  /** Machine condition (0..1) and culture (0..1, algae tanks and hydroponic beds). Missing = 1. */
  readonly condition = new Map<string, number>();
  readonly culture = new Map<string, number>();
  /** Anchor key → machine type */
  readonly machines = new Map<string, string>();
  /** Anchor key → state (default: type default) */
  readonly states = new Map<string, MachineState>();
  /** Anchor key → facing */
  readonly facing = new Map<string, number>();
  readonly cables = new Set<string>();
  /** Oxygen pipes */
  readonly pipes = new Set<string>();
  /** CO2 pipes: a second pipe layer, separate from the oxygen pipes */
  readonly co2Pipes = new Set<string>();
  /** Cut cables: they carry no power until repaired (subset of cables) */
  readonly brokenCables = new Set<string>();
  /**
   * The crew and the corpses. Null until a simulation spawns them (a new ship, or a save from before version 7).
   * Kept on the ship so that it is saved; undo and redo keep the current crew (see main.ts).
   */
  crewState: CrewRoster | null = null;
  /** Planned construction: floor, walls, doors, cables and pipes that the crew has yet to build or take down (M5.5) */
  orders: Map<string, Order> = new Map();
  revision = 0;
  private cache: Derived | null = null;

  private touch(): void {
    this.cache = null;
    this.revision++;
  }

  derive(): Derived {
    return (this.cache ??= this.computeAll());
  }

  isInterior(edge: string): boolean {
    const [a, b] = edgeCells(edge);
    return this.floor.has(cellKey(...a)) && this.floor.has(cellKey(...b));
  }

  /** Plates (on) or unplates (off) one outer edge. Only outer edges can be plated. */
  setPlate(edge: string, on: boolean): boolean {
    if (on) {
      if (this.edgeKind(edge) !== 'hull' || this.hull.has(edge)) return false;
      this.hull.add(edge);
    } else if (!this.hull.delete(edge)) return false;
    this.touch();
    return true;
  }
  /** Outer edges with plating. */
  platedEdges(): string[] {
    return this.hullEdges().filter((e) => this.hull.has(e));
  }
  /** Outer edges without plating: open to space (cached with the rooms). */
  openEdges(): string[] {
    return this.derive().open;
  }

  /** Condition of the machine at an anchor (1 when none is stored). */
  conditionOf(anchor: string): number {
    return this.condition.get(anchor) ?? 1;
  }
  /** Culture of the machine at an anchor (1 when none is stored). */
  cultureOf(anchor: string): number {
    return this.culture.get(anchor) ?? 1;
  }
  setCondition(anchor: string, v: number): void {
    this.setPart(this.condition, anchor, v);
  }
  setCulture(anchor: string, v: number): void {
    this.setPart(this.culture, anchor, v);
  }
  private setPart(map: Map<string, number>, anchor: string, v: number): void {
    const x = Math.min(1, Math.max(0, v));
    if (x >= 1) map.delete(anchor);
    else map.set(anchor, x);
  }

  edgeKind(edge: string): EdgeKind {
    const [a, b] = edgeCells(edge);
    const fa = this.floor.has(cellKey(...a)), fb = this.floor.has(cellKey(...b));
    if (!fa && !fb) return 'empty';
    if (fa !== fb) return 'hull';
    if (this.airlockDoors.has(edge)) return 'airlock';
    if (this.doors.has(edge)) return 'door';
    if (this.walls.has(edge)) return 'wall';
    return 'open';
  }

  private sharesMachine(edge: string): boolean {
    if (!this.machines.size) return false; // no derived data needed while the ship has no machines
    const [a, b] = edgeCells(edge);
    const occ = this.derive().occ;
    const x = occ.get(cellKey(...a));
    return x !== undefined && x === occ.get(cellKey(...b));
  }

  /** Add or remove one floor triangle. Removing it also removes its machine, cables, pipes and edges. */
  setFloor(cell: string, on: boolean): boolean {
    if (on === this.floor.has(cell)) return false;
    if (on) this.floor.add(cell);
    else {
      const anchor = this.derive().occ.get(cell);
      if (anchor !== undefined) this.dropMachine(anchor);
      this.floor.delete(cell);
      this.cables.delete(cell);
      this.pipes.delete(cell);
      this.co2Pipes.delete(cell);
      this.brokenCables.delete(cell);
      const [i, j, d] = parseCell(cell);
      for (const e of cellEdges(i, j, d)) { this.walls.delete(e); this.doors.delete(e); this.airlockDoors.delete(e); }
    }
    this.updateHull(cell);
    this.touch();
    return true;
  }

  /** Plating follows the floor: an edge is plated when floor lies on exactly one side of it (new outer edges are plated, edges that became interior lose it). */
  private updateHull(cell: string): void {
    const [i, j, d] = parseCell(cell);
    for (const e of cellEdges(i, j, d)) {
      if (this.edgeKind(e) === 'hull') this.hull.add(e);
      else this.hull.delete(e);
    }
  }

  /** Whether an airlock door may be made on this edge: an interior edge with no machine on it, or a plated outer edge (SM6 phase 7). */
  airlockAllowed(edge: string): boolean {
    if (this.airlockDoors.has(edge)) return false;
    if (this.isInterior(edge)) return !this.sharesMachine(edge);
    return this.edgeKind(edge) === 'hull' && this.hull.has(edge);
  }

  /**
   * An airlock door on an interior edge (replacing a wall or door) or on an outer edge (replacing its plating).
   * Taking an interior one down restores the wall; an outer one leaves its plating, which it never lost.
   */
  setAirlockDoor(edge: string, on: boolean): boolean {
    if (on) {
      if (!this.airlockAllowed(edge)) return false;
      if (this.isInterior(edge)) {
        this.walls.delete(edge);
        this.doors.delete(edge);
      }
      this.airlockDoors.add(edge);
    } else {
      if (!this.airlockDoors.delete(edge)) return false;
      if (this.isInterior(edge)) this.walls.add(edge);
    }
    this.touch();
    return true;
  }

  /** Seals or unseals the doors of a room (SM6 phase 10). */
  setSealed(anchor: string, on: boolean): boolean {
    if (on === this.sealedRooms.has(anchor)) return false;
    if (on) this.sealedRooms.add(anchor); else this.sealedRooms.delete(anchor);
    this.touch();
    return true;
  }

  /** Opens or closes an emergency vent (SM6 phase 10). */
  setVent(anchor: string, open: boolean): boolean {
    if (open === this.ventOpen.has(anchor)) return false;
    if (open) this.ventOpen.add(anchor); else this.ventOpen.delete(anchor);
    this.touch();
    return true;
  }

  setWall(edge: string, on: boolean): boolean {
    if (on) {
      if (!this.isInterior(edge) || this.walls.has(edge) || this.sharesMachine(edge)) return false;
      this.walls.add(edge);
      this.doors.delete(edge);
      this.airlockDoors.delete(edge);
    } else if (!this.walls.delete(edge)) return false;
    this.touch();
    return true;
  }

  setDoor(edge: string, on: boolean): boolean {
    if (on) {
      if (!this.isInterior(edge) || this.doors.has(edge) || this.sharesMachine(edge)) return false;
      this.doors.add(edge);
      this.walls.delete(edge);
      this.airlockDoors.delete(edge);
    } else if (!this.doors.delete(edge)) return false;
    this.touch();
    return true;
  }

  /** Place or remove a cable (power) on a triangle. */
  setCable(cell: string, on: boolean): boolean {
    const changed = this.setLayer(this.cables, cell, on);
    if (!on) this.brokenCables.delete(cell);
    return changed;
  }

  /** Cut (on) or repair (off) a cable. Only existing cables can be cut. */
  setCableBroken(cell: string, on: boolean): boolean {
    if (!this.cables.has(cell) || on === this.brokenCables.has(cell)) return false;
    if (on) this.brokenCables.add(cell); else this.brokenCables.delete(cell);
    this.touch();
    return true;
  }

  /** Place or remove an oxygen pipe on a triangle. */
  setPipe(cell: string, on: boolean): boolean {
    return this.setLayer(this.pipes, cell, on);
  }

  /** Place or remove a CO2 pipe on a triangle. */
  setCo2Pipe(cell: string, on: boolean): boolean {
    return this.setLayer(this.co2Pipes, cell, on);
  }

  private setLayer(layer: Set<string>, cell: string, on: boolean): boolean {
    if (!this.floor.has(cell)) return false;
    if (on === layer.has(cell)) return false;
    if (on) layer.add(cell); else layer.delete(cell);
    this.touch();
    return true;
  }

  setState(anchor: string, state: MachineState): boolean {
    if (!this.machines.has(anchor) || this.states.get(anchor) === state) return false;
    this.states.set(anchor, state);
    this.touch();
    return true;
  }

  /** Facing 0–7 (45° each). The footprint stays the same; only the orientation changes. */
  setFacing(anchor: string, dir: number): boolean {
    const d = ((dir % 8) + 8) % 8;
    if (!this.machines.has(anchor) || this.facing.get(anchor) === d) return false;
    this.facing.set(anchor, d);
    this.touch();
    return true;
  }

  /** Reason why a machine does not fit here, otherwise null. Any triangle of the square works as `anchor`. */
  machineProblem(anchor: string, typeId: string): string | null {
    if (!MACHINES[typeId]) return 'Unknown machine type.';
    const a = squareAnchor(anchor);
    const cells = machineCells(typeId, a);
    const d = this.derive();
    for (const k of cells) if (!this.floor.has(k)) return 'The machine has no floor underneath.';
    for (const k of cells) if (d.occ.has(k)) return 'A machine already stands here.';
    const roomOf = d.byCell.get(a);
    for (const k of cells) if (d.byCell.get(k) !== roomOf) return 'The machine would cross a wall or door.';
    if (typeId === 'notventil' && !cells.some((k) => cellEdges(...parseCell(k)).some((e) => this.edgeKind(e) === 'hull'))) return 'Must stand against the outer hull.';
    return null;
  }

  placeMachine(anchor: string, typeId: string, facing = 0): boolean {
    if (this.machineProblem(anchor, typeId) !== null) return false;
    const a = squareAnchor(anchor);
    this.machines.set(a, typeId);
    this.states.set(a, MACHINES[typeId].defState);
    this.facing.set(a, ((facing % 8) + 8) % 8);
    this.touch();
    return true;
  }

  removeMachineAt(cell: string): boolean {
    const anchor = this.derive().occ.get(cell);
    if (anchor === undefined) return false;
    this.dropMachine(anchor);
    this.touch();
    return true;
  }

  /** Sets the fill target of an electrolyser (0 to 1, in steps of 0.1 from the panel). */
  setElectroTarget(anchor: string, target: number): boolean {
    if (this.machines.get(anchor) !== 'elektrolyse') return false;
    this.electroTarget.set(anchor, Math.max(0, Math.min(1, target)));
    return true;
  }

  private dropMachine(anchor: string): void {
    this.electroTarget.delete(anchor);
    this.machines.delete(anchor);
    this.states.delete(anchor);
    this.facing.delete(anchor);
    this.condition.delete(anchor);
    this.culture.delete(anchor);
  }

  machineAt(cell: string): MachineInst | undefined {
    const d = this.derive();
    const a = d.occ.get(cell);
    return a === undefined ? undefined : d.list.find((m) => m.anchor === a);
  }

  machineList(): MachineInst[] {
    return this.derive().list;
  }

  /** All hull edges. */
  hullEdges(): string[] {
    const out: string[] = [];
    for (const k of this.floor) {
      const [i, j, d] = parseCell(k);
      for (const e of EDGE_INDICES) {
        if (!this.floor.has(cellKey(...neighbor(i, j, d, e)))) out.push(edgeKey(i, j, d, e));
      }
    }
    return out;
  }

  private computeAll(): Derived {
    const byCell = new Map<string, number>();
    const rooms: Room[] = [];
    // Rooms are sets of connected squares (step 2 of the square-grid overhaul). A square's four triangles
    // always share one room; walls and doors sit on the square sides, so the flood fill crosses only sides.
    for (const start of [...this.floor].sort()) {
      if (byCell.has(start)) continue;
      const id = rooms.length;
      const cells: string[] = [];
      const doors = new Set<string>();
      const [si, sj] = parseCell(start);
      const stack: [number, number][] = [[si, sj]];
      const seenSq = new Set<string>([squareKey(si, sj)]);
      while (stack.length) {
        const [i, j] = stack.pop()!;
        for (const sub of subTiles(i, j)) {
          if (!this.floor.has(cellKey(...sub))) continue;
          const k = cellKey(...sub);
          byCell.set(k, id);
          cells.push(k);
        }
        for (const d of [0, 1, 2, 3]) {
          if (!this.floor.has(cellKey(i, j, d))) continue;
          const ek = edgeKey(i, j, d, 2);
          const [ni, nj, nd] = neighbor(i, j, d, 2);
          const n = cellKey(ni, nj, nd);
          if (!this.floor.has(n)) continue;
          if (this.doors.has(ek) || this.airlockDoors.has(ek)) { doors.add(ek); continue; }
          if (this.walls.has(ek) || seenSq.has(squareKey(ni, nj))) continue;
          seenSq.add(squareKey(ni, nj));
          stack.push([ni, nj]);
        }
      }
      rooms.push({ id, cells, doors: [...doors], anchor: start, machines: [], type: 'Empty', open: [] });
    }

    // Open edges per room: outer edges (no floor beyond) without plating
    const openAll: string[] = [];
    for (const room of rooms) {
      for (const k of room.cells) {
        const [i, j, d] = parseCell(k);
        for (const e of EDGE_INDICES) {
          if (this.floor.has(cellKey(...neighbor(i, j, d, e)))) continue;
          const ek = edgeKey(i, j, d, e);
          if (this.hull.has(ek)) continue;
          room.open.push(ek);
          openAll.push(ek);
        }
      }
    }
    const occ = new Map<string, string>();
    const list: MachineInst[] = [];
    for (const [anchor, type] of this.machines) {
      const cells = machineCells(type, anchor);
      list.push({
        anchor,
        type,
        cells,
        state: this.states.get(anchor) ?? MACHINES[type].defState,
        facing: this.facing.get(anchor) ?? 0,
      });
      for (const k of cells) occ.set(k, anchor);
      const rid = byCell.get(anchor);
      if (rid !== undefined) rooms[rid].machines.push(anchor);
    }
    for (const room of rooms) {
      const counts = new Map<string, number>();
      for (const a of room.machines) {
        const rt = MACHINES[this.machines.get(a)!].roomType;
        if (rt) counts.set(rt, (counts.get(rt) ?? 0) + 1);
      }
      let best = 0;
      for (const [name, n] of counts) if (n > best) { best = n; room.type = name; }
    }
    return { rooms, byCell, occ, list, open: openAll };
  }

  rooms(): Room[] {
    return this.derive().rooms;
  }

  roomAt(cell: string): Room | undefined {
    const d = this.derive();
    const id = d.byCell.get(cell);
    return id === undefined ? undefined : d.rooms[id];
  }

  toJSON(): ShipData {
    return {
      format: SHIP_FORMAT,
      version: SHIP_VERSION,
      floor: [...this.floor].sort(),
      walls: [...this.walls].sort(),
      doors: [...this.doors].sort(),
      machines: [...this.machines]
        .sort()
        .map(([a, t]): MachineRecord => [a, t, this.facing.get(a) ?? 0, this.states.get(a) ?? MACHINES[t].defState]),
      cables: [...this.cables].sort(),
      pipes: [...this.pipes].sort(),
      co2Pipes: [...this.co2Pipes].sort(),
      brokenCables: [...this.brokenCables].sort(),
      hull: [...this.hull].sort(),
      airlockDoors: [...this.airlockDoors].sort(),
      sealedRooms: [...this.sealedRooms].sort(),
      ventOpen: [...this.ventOpen].sort(),
      electroTarget: [...this.electroTarget].sort((x, y) => (x[0] < y[0] ? -1 : 1)),
      condition: [...this.condition].filter(([, v]) => v < 1).map(([a, v]) => [a, Math.round(v * 1000) / 1000] as [string, number]).sort((x, y) => (x[0] < y[0] ? -1 : 1)),
      culture: [...this.culture].filter(([, v]) => v < 1).map(([a, v]) => [a, Math.round(v * 1000) / 1000] as [string, number]).sort((x, y) => (x[0] < y[0] ? -1 : 1)),
      orders: [...this.orders.values()],
      ...(this.crewState ? {
        crew: this.crewState.crew,
        corpses: this.crewState.corpses,
        jobs: this.crewState.jobs,
        items: this.crewState.items,
        storage: this.crewState.storage,
        director: this.crewState.director,
        contamination: this.crewState.contamination,
        stats: this.crewState.stats,
        log: this.crewState.log ?? [],
        fire: this.crewState.fire ?? {},
        scorch: this.crewState.scorch ?? {},
        scenario: this.crewState.scenario ?? null,
      } : {}),
    };
  }

  static fromJSON(data: unknown): Ship {
    const d = data as Partial<ShipData> | null;
    const version = (d as { version?: unknown } | null)?.version;
    if (!d || d.format !== SHIP_FORMAT || !LOADABLE_VERSIONS.includes(version as number)) {
      throw new Error('Not a valid ship file (format or version does not match).');
    }
    const ship = new Ship();
    for (const k of d.floor ?? []) ship.floor.add(String(k));
    // Version 12 stores the plating. Older saves load fully plated (every outer edge).
    if ((version as number) >= 12) {
      for (const k of d.hull ?? []) if (ship.edgeKind(String(k)) === 'hull') ship.hull.add(String(k));
    } else {
      for (const e of ship.hullEdges()) ship.hull.add(e);
    }
    for (const k of d.walls ?? []) if (ship.isInterior(String(k))) ship.walls.add(String(k));
    for (const k of d.doors ?? []) if (ship.isInterior(String(k))) ship.doors.add(String(k));
    for (const k of d.airlockDoors ?? []) if (ship.isInterior(String(k)) || ship.hull.has(String(k))) ship.airlockDoors.add(String(k));
    for (const k of d.sealedRooms ?? []) ship.sealedRooms.add(String(k));
    for (const k of d.ventOpen ?? []) ship.ventOpen.add(String(k));
    for (const [a, v] of d.electroTarget ?? []) ship.electroTarget.set(String(a), Number(v));
    const used = new Set<string>();
    for (const rec of (d.machines ?? []) as unknown[][]) {
      const [anchor, type, dir, state] = rec as [string, string, number?, MachineState?];
      if (!MACHINES[type]) continue;
      const a = squareAnchor(anchor);
      const cells = machineCells(type, a);
      if (!cells.every((k) => ship.floor.has(k)) || cells.some((k) => used.has(k))) continue;
      for (const k of cells) used.add(k);
      ship.machines.set(a, type);
      ship.facing.set(a, typeof dir === 'number' ? dir : 0);
      ship.states.set(a, state ?? MACHINES[type].defState);
    }
    for (const [a, v] of d.condition ?? []) ship.setCondition(String(a), Number(v));
    for (const [a, v] of d.culture ?? []) ship.setCulture(String(a), Number(v));
    for (const k of d.cables ?? []) if (ship.floor.has(String(k))) ship.cables.add(String(k));
    for (const k of d.pipes ?? []) if (ship.floor.has(String(k))) ship.pipes.add(String(k));
    for (const k of d.co2Pipes ?? []) if (ship.floor.has(String(k))) ship.co2Pipes.add(String(k));
    // Version 5 vents become oxygen outlets (where the outlet fits)
    for (const k of d.vents ?? []) if (ship.floor.has(String(k))) ship.placeMachine(String(k), 'o2auslass');
    for (const k of d.brokenCables ?? []) if (ship.cables.has(String(k))) ship.brokenCables.add(String(k));
    for (const v of d.orders ?? []) {
      const o = readOrder(v);
      if (o) ship.orders.set(orderId(o), o);
    }
    if (Array.isArray(d.crew)) {
      // Members from older saves get the defaults of newMember for the fields they lack
      // Version 21: equipment. Older saves had one suit per crew member and per locker: each suit becomes the four EVA pieces.
      const items: Record<number, Item> = {};
      const storage: Record<string, number[]> = {};
      if ((version as number) >= 21) {
        for (const [k, v] of Object.entries(d.items ?? {})) items[Number(k)] = v as Item;
        for (const [k, v] of Object.entries(d.storage ?? {})) storage[k] = Array.isArray(v) ? v.map(Number) : [];
      }
      let uidNext = 1;
      const newPiece = (def: string, air?: number): number => {
        const uid = uidNext++;
        items[uid] = { uid, def, condition: 1, ...(air !== undefined ? { air } : {}) };
        return uid;
      };
      const newSet = (airFrac: number): number[] => EVA_SET.map((def) => newPiece(def, def === 'eva_torso' ? airFrac * EVA_O2 : undefined));
      if ((version as number) < 21) {
        // The air of a v20 suit was in units of the old full suit (O2 per person for 90 sim s)
        const oldFull = (O2_PER_PERSON_DAY * 90) / DAY_SECONDS;
        const frac = (air: number): number => Math.max(0, Math.min(1, air / oldFull));
        for (const [a, list] of Object.entries(d.lockers ?? {})) storage[a] = (Array.isArray(list) ? list : []).flatMap((air) => newSet(frac(Number(air))));
      }
      const crew = d.crew.map((c) => {
        const { suit, ...rest } = c as typeof c & { suit?: { air: number } | null };
        const m = { ...newMember(c.id, c.name, c.cell, c.bunk), ...rest, conditions: migrateConditions(c.conditions) };
        if ((version as number) < 21) {
          m.equipment = {};
          if (suit) {
            const oldFull = (O2_PER_PERSON_DAY * 90) / DAY_SECONDS;
            const pieces = newSet(Math.max(0, Math.min(1, suit.air / oldFull)));
            EVA_SET.forEach((def, i) => equip(m.equipment, ITEMS[def], pieces[i]));
          }
        }
        return m;
      });
      ship.crewState = {
        crew,
        items,
        storage,
        corpses: Array.isArray(d.corpses) ? d.corpses : [],
        jobs: Array.isArray(d.jobs) ? d.jobs : [],
        director: loadDirector(d.director),
        contamination: d.contamination ?? {},
        stats: d.stats ?? { buried: 0, jettisoned: 0 },
        log: Array.isArray(d.log) ? d.log : [],
        fire: d.fire && typeof d.fire === 'object' ? d.fire : {},
        scorch: d.scorch && typeof d.scorch === 'object' ? d.scorch : {},
        scenario: loadScenario(d.scenario),
      };
    }
    ship.touch();
    return ship;
  }

  /** Plans a construction order (replaces an order for the same thing). */
  addOrder(o: Order): void {
    this.orders.set(orderId(o), o);
    this.touch();
  }

  removeOrder(id: string): boolean {
    const done = this.orders.delete(id);
    if (done) this.touch();
    return done;
  }

  clear(): void {
    this.floor.clear();
    this.hull.clear();
    this.airlockDoors.clear();
    this.electroTarget.clear();
    this.condition.clear();
    this.culture.clear();
    this.orders.clear();
    this.walls.clear();
    this.doors.clear();
    this.machines.clear();
    this.states.clear();
    this.facing.clear();
    this.cables.clear();
    this.pipes.clear();
    this.co2Pipes.clear();
    this.brokenCables.clear();
    this.crewState = null;
    this.touch();
  }
}
