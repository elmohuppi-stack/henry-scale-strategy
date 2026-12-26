// Ship model: floor triangles, walls, doors, machines, cables and pipes on the square grid
// (each square split into four triangles, see grid.ts). Cells are keys "i,j,d".
// Rules:
//  - Floor and wall tiles are triangle sets (triangle-tiles plan, step 2); a triangle is never both.
//  - Door groups are squares that crew walk through; they belong to no room.
//  - Walls, doors and the hull are read-only views derived from the tiles (temporary compatibility layer).
//  - Rooms = connected floor triangles that touch through a shared point (tiles.ts).
//  - Machines cover whole squares and lie entirely on floor, in the same room, without overlap.
//  - Room type = type of the most common machine in the room ("Empty" if there is none).
//  - Cables (power) and pipes (oxygen) lie on floor triangles.

import { cellKey, diagonalStrip, edgeCells, edgeKey, isCenter, leakPoints, neighbor, parseCell, parseEdge, parseSquare, squareAnchor, subTiles, touching, EDGE_INDICES } from './grid';
import { roomsOnly, tileLayout } from './tiles';
import { MACHINES, machineCells, type MachineState } from './machines';
import { migrateConditions, newMember, type CrewRoster, type CrewMember, type Corpse } from './crew';
import type { LogEntry } from './log';
import type { Job } from './jobs';
import { type Order, orderId, readOrder } from './orders';

import { loadScenario } from './scenario';
import type { Item } from './items';

export const SHIP_FORMAT = 'raumschiff-dreieck';
/** Version 7 adds the crew and corpses. Version 8 adds jobs, contamination, crew skills, genes and traits. Version 9 adds planned construction (orders). Version 10 adds the CO2 pipes. Version 11 adds the log. Version 12 adds the hull plating. Version 13 adds machine condition and culture. Version 14 adds injury causes. */
/** Version 22: squares. Floors, rooms and machines are on whole squares; walls and doors only on square sides. Older saves are refused. */
export const SHIP_VERSION = 23;
/** Only the current version loads: triangle-based saves (21 and older) are refused. */
const LOADABLE_VERSIONS = [SHIP_VERSION];

/** Machine in the save format: [anchor, type, facing 0–7, state] */
export type MachineRecord = [string, string, number, MachineState];

export interface ShipData {
  format: typeof SHIP_FORMAT;
  version: typeof SHIP_VERSION;
  floor: string[];
  /** Version 23: wall tiles (triangle keys) */
  walls: string[];
  /** Version 23: door groups: their squares, and whether the group is an airlock */
  doorGroups?: { squares: string[]; airlock: boolean }[];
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
  /** Version 13: machine condition and culture, only the values below 1 (older saves: all 1) */
  condition?: [string, number][];
  culture?: [string, number][];
  /** Version 15: the suits held in each suit locker (anchor → O2 per suit). Version 21 replaces it with items and storage. */
  lockers?: Record<string, number[]>;
  /** Version 21: every item by uid, and the uids held in each storage machine (equipment framework E1) */
  items?: Record<string, Item>;
  storage?: Record<string, number[]>;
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
  /** Leak points of the room: lattice points touched by its floor and by space (triangle-tiles §3.3) */
  leaks: number;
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


export interface Outlines {
  walls: Set<string>;
  doors: Set<string>;
  airlockDoors: Set<string>;
  hull: Set<string>;
}

interface Derived {
  rooms: Room[];
  byCell: Map<string, number>;
  occ: Map<string, string>;
  list: MachineInst[];
  /** Outer edges without plating, all rooms */
  open: string[];
}

/** A door: its squares (crew walk through them) and whether it is an airlock. */
export interface DoorGroup {
  squares: string[];
  airlock: boolean;
}

export class Ship {
  readonly floor = new Set<string>();
  /** Wall tiles: triangles that are neither floor nor space. Source of truth for walls. */
  readonly wallTiles = new Set<string>();
  /** Door squares by square key (each square of a door group maps to the group). Source of truth for doors. */
  readonly doorGroups = new Map<string, DoorGroup>();
  /** Rooms whose doors the captain has sealed (by room anchor) */
  readonly sealedRooms = new Set<string>();
  /** Emergency vents set open (by machine anchor) */
  readonly ventOpen = new Set<string>();
  /** Fill target per electrolyser, by anchor (SM6 phase 8); missing means ELECTRO_FILL_TARGET */
  readonly electroTarget = new Map<string, number>();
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
  private occCache: { rev: number; occ: Map<string, string> } | null = null;
  private roomCache: { rev: number; byCell: Map<string, number> } | null = null;

  private touch(): void {
    this.cache = null;
    this.revision++;
  }

  derive(): Derived {
    return (this.cache ??= this.computeAll());
  }

  /** A wall tile on one side of this side edge and floor on the other. */
  wallOnEdge(edge: string): boolean {
    const [a, b] = edgeCells(edge);
    const ka = cellKey(...a), kb = cellKey(...b);
    return (this.wallTiles.has(ka) && this.floor.has(kb)) || (this.wallTiles.has(kb) && this.floor.has(ka));
  }

  /** The door group on this side edge (a door square on one side; floor, or space for an airlock, on the other), or null. */
  doorOnEdge(edge: string): DoorGroup | null {
    const [a, b] = edgeCells(edge);
    const doorTris = this.doorTriangles();
    for (const [inside, outside] of [[a, b], [b, a]] as const) {
      const ki = cellKey(...inside), ko = cellKey(...outside);
      if (!doorTris.has(ki) || doorTris.has(ko)) continue;
      const group = this.doorGroups.get(`${inside[0]},${inside[1]}`);
      if (group && (this.floor.has(ko) || group.airlock)) return group;
    }
    return null;
  }

  private outlineCache: { rev: number; value: Outlines } | null = null;
  /**
   * The outlines of the tiles, for drawing and for the few places that list edges: walls (floor against a wall tile),
   * doors and airlock doors (a door square against floor, or against space for an airlock), and the hull (wall tiles
   * against space). Built from the tiles and cached per revision; nothing here is stored.
   */
  outlines(): Outlines {
    if (this.outlineCache?.rev === this.revision) return this.outlineCache.value;
    const walls = new Set<string>(), doors = new Set<string>(), airlockDoors = new Set<string>(), hull = new Set<string>();
    const doorTris = this.doorTriangles();
    for (const k of this.floor) {
      const [i, j, d] = parseCell(k);
      for (const e of EDGE_INDICES) {
        if (this.wallTiles.has(cellKey(...neighbor(i, j, d, e)))) walls.add(edgeKey(i, j, d, e));
      }
    }
    for (const group of this.doorGroups.values()) {
      for (const s of group.squares) {
        const [i, j] = parseSquare(s);
        for (let d = 0; d < 4; d++) {
          const ek = edgeKey(i, j, d, 2);
          const n = cellKey(...neighbor(i, j, d, 2));
          if (doorTris.has(n)) continue;
          if (this.floor.has(n)) {
            doors.add(ek);
            if (group.airlock) airlockDoors.add(ek);
          } else if (group.airlock) {
            airlockDoors.add(ek);
          }
        }
      }
    }
    for (const k of this.wallTiles) {
      const [i, j, d] = parseCell(k);
      for (const e of EDGE_INDICES) {
        const n = cellKey(...neighbor(i, j, d, e));
        if (!this.floor.has(n) && !this.wallTiles.has(n)) hull.add(edgeKey(i, j, d, e));
      }
    }
    const value: Outlines = { walls, doors, airlockDoors, hull };
    this.outlineCache = { rev: this.revision, value };
    return value;
  }

  /** Room of each floor triangle, from the rooms alone: the placement checks use it without the leak points. */
  roomOfCells(): Map<string, number> {
    if (this.roomCache?.rev === this.revision) return this.roomCache.byCell;
    const byCell = roomsOnly(this.roomFloor(), this.blockedForRooms()).roomOf;
    this.roomCache = { rev: this.revision, byCell };
    return byCell;
  }

  /** Floor that belongs to rooms: door squares are walkable but belong to no room. */
  private roomFloor(): Set<string> {
    const doorTris = this.doorTriangles();
    const roomFloor = new Set<string>();
    for (const k of this.floor) if (!doorTris.has(k)) roomFloor.add(k);
    return roomFloor;
  }

  /** Triangles of every door square. Cached per revision: the simulation asks for it many times a step. Callers only read it. */
  private doorTrisCache: { rev: number; value: Set<string> } | null = null;

  private doorTriangles(): Set<string> {
    if (this.doorTrisCache?.rev === this.revision) return this.doorTrisCache.value;
    const doorTris = new Set<string>();
    for (const s of this.doorGroups.keys()) {
      const [i, j] = parseSquare(s);
      for (const k of subTiles(i, j)) doorTris.add(cellKey(...k));
    }
    this.doorTrisCache = { rev: this.revision, value: doorTris };
    return doorTris;
  }

  private blockedForRooms(): Set<string> {
    return new Set<string>([...this.wallTiles, ...this.doorTriangles()]);
  }

  /** Machine footprints by cell (cell -> anchor). Built from the machines alone, so it does not need the room layout. */
  occupancy(): Map<string, string> {
    if (this.occCache?.rev === this.revision) return this.occCache.occ;
    const occ = new Map<string, string>();
    for (const [anchor, type] of this.machines) for (const k of machineCells(type, anchor)) occ.set(k, anchor);
    this.occCache = { rev: this.revision, occ };
    return occ;
  }

  isInterior(edge: string): boolean {
    const [a, b] = edgeCells(edge);
    return this.floor.has(cellKey(...a)) && this.floor.has(cellKey(...b));
  }

  /** A square side (both ends are corners). Half-diagonals run from a corner to a centre (overhaul step 2). */
  isSideEdge(edge: string): boolean {
    const [p, q] = parseEdge(edge);
    return !isCenter(p) && !isCenter(q);
  }

  /** Outer edges open to space: floor facing space with no wall tile between (cached with the rooms). */
  openEdges(): string[] {
    return this.derive().open;
  }


  /**
   * A door group (triangle-tiles §3.5): squares in one straight line, crossed along that line. Each square must be
   * floor with no machine on it. Its two ends open onto floor (two rooms); an airlock may open onto space at one end.
   */
  setDoorGroup(squares: string[], airlock = false): boolean {
    if (!squares.length) return false;
    const cells = squares.map((q) => q.split(',').map(Number) as [number, number]);
    const occ = this.occupancy();
    const isRoom = (i: number, j: number): boolean => this.hasSquare(i, j) && !this.doorGroups.has(`${i},${j}`);
    const axes: ('i' | 'j')[] = cells.length === 1 ? ['i', 'j'] : [cells.every(([i]) => i === cells[0][0]) ? 'j' : 'i'];
    if (cells.length > 1 && !cells.every(([i, j]) => (axes[0] === 'j' ? i === cells[0][0] : j === cells[0][1]))) return false;
    for (const [i, j] of cells) {
      if (!this.hasSquare(i, j) || this.doorGroups.has(`${i},${j}`)) return false;
      if (subTiles(i, j).some((k) => occ.has(cellKey(...k)))) return false;
    }
    const along = axes[0] === 'j' ? 1 : 0;
    cells.sort((p, q) => p[along] - q[along]);
    for (let n = 1; n < cells.length; n++) if (cells[n][along] !== cells[n - 1][along] + 1) return false;
    const first = cells[0], last = cells[cells.length - 1];
    let ok = false;
    for (const ax of axes) {
      const a = ax === 'j' ? 1 : 0;
      const lo = cells.length === 1 ? [first[0] - (a === 0 ? 1 : 0), first[1] - (a === 1 ? 1 : 0)] : [first[0] - (a === 0 ? 1 : 0), first[1] - (a === 1 ? 1 : 0)];
      const hi = [last[0] + (a === 0 ? 1 : 0), last[1] + (a === 1 ? 1 : 0)];
      const loRoom = isRoom(lo[0], lo[1]), hiRoom = isRoom(hi[0], hi[1]);
      if ((loRoom && hiRoom) || (airlock && (loRoom || hiRoom))) { ok = true; break; }
    }
    if (!ok) return false;
    const group: DoorGroup = { squares: cells.map(([i, j]) => `${i},${j}`), airlock };
    for (const q of group.squares) this.doorGroups.set(q, group);
    this.touch();
    return true;
  }

  /**
   * A diagonal door (triangle-tiles §3.5): two squares along a diagonal strip, whose strip triangles are walls now. The
   * door clears those squares and makes the door group; if the door is not valid, nothing changes.
   */
  /** Whether a diagonal door would be valid on these two squares (checked on a copy, so the ship is not changed). */
  canDiagonalDoor(squares: string[], airlock = false): boolean {
    return Ship.fromJSON(this.toJSON()).setDiagonalDoor(squares, airlock);
  }

  setDiagonalDoor(squares: string[], airlock = false): boolean {
    if (squares.length !== 2) return false;
    const inSquares = new Set(squares);
    const strip = squares.some((q) => {
      const [i, j] = q.split(',').map(Number);
      return (['/', '\\'] as const).some((slope) => {
        const tris = diagonalStrip(i, j, 1, slope);
        return tris.length === 4 && tris.every((k) => this.wallTiles.has(k) && inSquares.has(k.split(',').slice(0, 2).join(',')));
      });
    });
    if (!strip) return false;
    const before = new Map<string, { floor: boolean; wall: boolean }>();
    for (const q of squares) {
      const [i, j] = q.split(',').map(Number);
      for (const t of subTiles(i, j)) {
        const k = cellKey(...t);
        before.set(k, { floor: this.floor.has(k), wall: this.wallTiles.has(k) });
        this.wallTiles.delete(k);
        this.floor.add(k);
      }
    }
    if (this.setDoorGroup(squares, airlock)) return true;
    for (const [k, was] of before) {
      if (was.floor) this.floor.add(k); else this.floor.delete(k);
      if (was.wall) this.wallTiles.add(k); else this.wallTiles.delete(k);
    }
    this.touch();
    return false;
  }

  /** The door group standing on a square, if any. */
  doorAt(square: string): DoorGroup | undefined {
    return this.doorGroups.get(square);
  }

  /**
   * Whether a door can stand on a square (triangle-tiles §3.5): the square is open floor or a full wall, has no machine
   * in it, and lies between two rooms along one line (an airlock: one room, the other side open to space).
   */
  canDoorSquare(sq: string, airlock: boolean): boolean {
    const [i, j] = parseSquare(sq);
    if (this.doorGroups.has(sq) || (!this.plainFloor(i, j) && !this.fullWall(i, j))) return false;
    const occ = this.occupancy();
    if (subTiles(i, j).some((k) => occ.has(cellKey(...k)))) return false;
    const isRoom = (a: number, b: number): boolean => this.hasSquare(a, b) && !this.doorGroups.has(`${a},${b}`);
    return ([[i - 1, j, i + 1, j], [i, j - 1, i, j + 1]] as const).some(([ai, aj, bi, bj]) => {
      const lo = isRoom(ai, aj), hi = isRoom(bi, bj);
      return (lo && hi) || (airlock && (lo || hi));
    });
  }

  /** The square a door on this side edge would take (either of its two squares), or null when neither can take one. */
  doorSquareFor(edge: string, airlock: boolean): string | null {
    if (!this.isSideEdge(edge)) return null;
    return this.sidesOf(edge).find((s) => this.canDoorSquare(s, airlock)) ?? null;
  }

  /** The door squares on the two sides of a square side edge. */
  doorSquaresOn(edge: string): string[] {
    return this.isSideEdge(edge) ? this.sidesOf(edge).filter((s) => this.doorGroups.has(s)) : [];
  }

  /** Makes a door on a square. A full wall square is opened first. False when the square cannot take one. */
  placeDoor(sq: string, airlock: boolean): boolean {
    if (!this.canDoorSquare(sq, airlock)) return false;
    const [i, j] = parseSquare(sq);
    for (let d = 0; d < 4; d++) { this.wallTiles.delete(cellKey(i, j, d)); this.floor.add(cellKey(i, j, d)); }
    this.doorGroups.set(sq, { squares: [sq], airlock });
    this.touch();
    return true;
  }

  /** Takes the door off a square (it stays open floor). False when the square has no door. */
  removeDoor(sq: string): boolean {
    const g = this.doorGroups.get(sq);
    if (!g) return false;
    for (const s of g.squares) this.doorGroups.delete(s);
    this.touch();
    return true;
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


  /** Add or remove one floor triangle. Adding one takes it off the wall tiles; removing one also removes its machine, cables, pipes and any door on its square. */
  setFloor(cell: string, on: boolean): boolean {
    if (on === this.floor.has(cell)) return false;
    if (on) {
      this.floor.add(cell);
      this.wallTiles.delete(cell);
    } else {
      const anchor = this.occupancy().get(cell);
      if (anchor !== undefined) this.dropMachine(anchor);
      this.floor.delete(cell);
      this.cables.delete(cell);
      this.pipes.delete(cell);
      this.co2Pipes.delete(cell);
      this.brokenCables.delete(cell);
      const [i, j] = parseCell(cell);
      this.doorGroups.delete(`${i},${j}`);
    }
    this.touch();
    return true;
  }

  /** Whether the square (i, j) is floor: all four of its triangles are. */
  hasSquare(i: number, j: number): boolean {
    for (let d = 0; d < 4; d++) if (!this.floor.has(cellKey(i, j, d))) return false;
    return true;
  }

  /**
   * Adds or removes a whole square (its four triangles together), the unit of the square grid (overhaul step 1).
   * Removing it removes its machine, cables, pipes and walls as setFloor does per triangle.
   */
  setSquare(i: number, j: number, on: boolean): boolean {
    let changed = false;
    for (const k of subTiles(i, j)) if (this.setFloor(cellKey(...k), on)) changed = true;
    return changed;
  }

  /** The square keys of the two sides of a square side edge. */
  private sidesOf(edge: string): [string, string] {
    const [a, b] = edgeCells(edge);
    return [`${a[0]},${a[1]}`, `${b[0]},${b[1]}`];
  }

  private plainFloor(i: number, j: number): boolean {
    return this.hasSquare(i, j) && !this.doorGroups.has(`${i},${j}`);
  }
  private fullWall(i: number, j: number): boolean {
    for (let d = 0; d < 4; d++) if (!this.wallTiles.has(cellKey(i, j, d))) return false;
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


  /** Sets or clears one wall tile (a triangle that is not floor). Cables and pipes on it go. */
  setWallTile(k: string, on: boolean): boolean {
    if (on) {
      if (this.wallTiles.has(k)) return false;
      this.wallify(k);
      return true;
    }
    if (!this.wallTiles.delete(k)) return false;
    this.touch();
    return true;
  }

  /** Turns one triangle into a wall tile: its cables, pipes and floor go with it. */
  private wallify(k: string): void {
    this.floor.delete(k);
    this.cables.delete(k);
    this.pipes.delete(k);
    this.co2Pipes.delete(k);
    this.brokenCables.delete(k);
    this.wallTiles.add(k);
    this.touch();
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
    const occ = this.occupancy();
    for (const k of cells) if (!this.floor.has(k)) return 'The machine has no floor underneath.';
    for (const k of cells) if (occ.has(k)) return 'A machine already stands here.';
    if (cells.some((k) => { const [i, j] = parseCell(k); return this.doorGroups.has(`${i},${j}`); })) return 'A door stands here.';
    const byCell = this.roomOfCells();
    const roomOf = byCell.get(a);
    for (const k of cells) if (byCell.get(k) !== roomOf) return 'The machine would cross a wall or door.';
    if (typeId === 'notventil' && !cells.some((k) => this.touchesHull(k))) return 'Must stand against the outer hull.';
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
    const anchor = this.occupancy().get(cell);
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

  private computeAll(): Derived {
    // Door squares are walkable but belong to no room: rooms are the floor around them
    const doorTris = this.doorTriangles();
    const groups = new Set<DoorGroup>(this.doorGroups.values());
    const roomFloor = this.roomFloor();
    const layout = tileLayout(roomFloor, new Set<string>([...this.wallTiles, ...doorTris]));
    const byCell = layout.roomOf;
    const rooms: Room[] = layout.rooms.map((cells, id) => ({ id, cells, doors: [], anchor: cells[0], machines: [], type: 'Empty', open: [], leaks: 0 }));
    for (const rid of layout.leaks.values()) rooms[rid].leaks++;
    const airlockDoors = new Set<string>();
    // Door edges: a side between a door square and floor (inside a room) or space (an airlock to space)
    for (const group of groups) {
      for (const s of group.squares) {
        const [i, j] = parseSquare(s);
        for (let d = 0; d < 4; d++) {
          const ek = edgeKey(i, j, d, 2);
          const n = cellKey(...neighbor(i, j, d, 2));
          if (doorTris.has(n)) continue;
          if (this.floor.has(n)) {
            if (group.airlock) airlockDoors.add(ek);
            const rid = byCell.get(n);
            if (rid !== undefined) rooms[rid].doors.push(ek);
          } else if (group.airlock) {
            airlockDoors.add(ek);
          }
        }
      }
    }
    // Open edges: floor facing space (an airlock closes its edge); wall edges: wall tiles facing floor
    const openAll: string[] = [];
    for (const k of this.floor) {
      const [i, j, d] = parseCell(k);
      for (const e of EDGE_INDICES) {
        const n = cellKey(...neighbor(i, j, d, e));
        if (this.floor.has(n)) continue;
        const ek = edgeKey(i, j, d, e);
        if (this.wallTiles.has(n)) continue;
        if (airlockDoors.has(ek)) continue;
        openAll.push(ek);
        const rid = byCell.get(k);
        if (rid !== undefined) rooms[rid].open.push(ek);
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

  /** Whether a triangle stands against the outer hull: a wall tile beside it touches space. */
  touchesHull(k: string): boolean {
    const [i, j, d] = parseCell(k);
    for (const e of EDGE_INDICES) {
      const w = cellKey(...neighbor(i, j, d, e));
      if (!this.wallTiles.has(w)) continue;
      // Any triangle of that wall square that faces space makes the wall the hull
      const [wi, wj] = parseCell(w);
      for (let wd = 0; wd < 4; wd++) {
        const wt = cellKey(wi, wj, wd);
        if (!this.wallTiles.has(wt)) continue;
        for (const e2 of EDGE_INDICES) {
          const sp = cellKey(...neighbor(wi, wj, wd, e2));
          if (!this.floor.has(sp) && !this.wallTiles.has(sp)) return true;
        }
      }
    }
    return false;
  }

  /** Whether the square (given as "i,j") still has a wall tile. */
  isWallSquare(sq: string): boolean {
    const [i, j] = sq.split(',').map(Number);
    return subTiles(i, j).some((k) => this.wallTiles.has(cellKey(...k)));
  }

  /**
   * Wall squares where a breach can open: a square with a wall tile that touches both room floor and empty space
   * (triangle-tiles §3.6). Sorted.
   */
  breachCandidates(): string[] {
    const out = new Set<string>();
    for (const k of this.wallTiles) {
      const [i, j] = parseCell(k);
      const sq = `${i},${j}`;
      if (out.has(sq)) continue;
      let floor = false, space = false;
      for (const t of subTiles(i, j)) {
        const c = cellKey(...t);
        if (!this.wallTiles.has(c)) continue;
        for (const n of touching(c)) {
          if (this.floor.has(n)) floor = true;
          else if (!this.wallTiles.has(n)) space = true;
        }
      }
      if (floor && space) out.add(sq);
    }
    return [...out].sort();
  }

  /** The four sides of a square, as edge keys (their outer side is the square side, index 2). */
  breachEdges(sq: string): string[] {
    const [i, j] = sq.split(',').map(Number);
    return [0, 1, 2, 3].map((d) => edgeKey(i, j, d, 2));
  }

  /** The side of a breached square that faces room floor: the air leaves through it and the repair stands there. */
  breachSide(sq: string): string {
    const [i, j] = sq.split(',').map(Number);
    for (let d = 0; d < 4; d++) {
      if (!this.wallTiles.has(cellKey(i, j, d))) continue;
      if (this.floor.has(cellKey(...neighbor(i, j, d, 2)))) return edgeKey(i, j, d, 2);
    }
    return edgeKey(i, j, 0, 2);
  }

  private leakMemo: { rev: number; key: string; out: Map<string, number> } | null = null;

  /**
   * The rooms and leak points of the ship, with the wall squares in `breaches` counted as empty space. Door triangles
   * count as walls for the rooms (their doors are paired by door groups, see world.ts).
   */
  private enclosureLayout(breaches: readonly string[]) {
    const doorTris = new Set<string>();
    for (const s of this.doorGroups.keys()) {
      const [i, j] = s.split(',').map(Number);
      for (const t of subTiles(i, j)) doorTris.add(cellKey(...t));
    }
    const roomFloor = new Set<string>();
    for (const k of this.floor) if (!doorTris.has(k)) roomFloor.add(k);
    const walls = new Set<string>([...this.wallTiles, ...doorTris]);
    for (const sq of breaches) {
      if (!this.isWallSquare(sq)) continue;
      const [i, j] = sq.split(',').map(Number);
      for (const t of subTiles(i, j)) walls.delete(cellKey(...t));
    }
    return tileLayout(roomFloor, walls);
  }

  /** Every leak point of the ship (lattice coordinates), for the red dots in the air and problem views (triangle-tiles §5). */
  /**
   * Leak points as they would be if the triangles `changed` became wall (or, with remove, became space), without
   * changing the ship (plan §5, live leak dots while dragging). Only the squares around the changes are checked; leak
   * points elsewhere stay as they are on the ship.
   */
  leakPreview(changed: string[], remove: boolean): [number, number][] {
    const set = new Set(changed);
    const isFloor = (k: string) => (remove ? this.floor.has(k) : this.floor.has(k) && !set.has(k));
    const isWall = (k: string) => (remove ? this.wallTiles.has(k) && !set.has(k) : this.wallTiles.has(k) || set.has(k));
    if (!changed.length) return this.leakPointList();
    let i0 = Infinity, j0 = Infinity, i1 = -Infinity, j1 = -Infinity;
    for (const k of changed) {
      const [i, j] = parseCell(k);
      i0 = Math.min(i0, i); j0 = Math.min(j0, j); i1 = Math.max(i1, i); j1 = Math.max(j1, j);
    }
    const pad = 2;
    i0 -= pad; j0 -= pad; i1 += pad; j1 += pad;
    const area: string[] = [];
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const t of subTiles(i, j)) area.push(cellKey(...t));
    // Lattice points are doubled: a point at world (x, y) has lattice (2x, 2y)
    const inBox = (X: number, Y: number) => X / 2 >= i0 && X / 2 <= i1 + 1 && Y / 2 >= j0 && Y / 2 <= j1 + 1;
    const out: [number, number][] = this.leakPointList().filter(([X, Y]) => !inBox(X, Y));
    for (const pk of leakPoints(isFloor, isWall, area).keys()) {
      const [X, Y] = pk.split(',').map(Number);
      out.push([X, Y]);
    }
    return out;
  }

  leakPointList(): [number, number][] {
    return [...this.enclosureLayout([]).leaks.keys()].map((pk) => pk.split(',').map(Number) as [number, number]);
  }

  /**
   * Leak points per room anchor, with the wall squares in `breaches` counted as empty space (triangle-tiles §3.4).
   * Memoised on the ship revision and the breach list.
   */
  leaksWith(breaches: readonly string[]): Map<string, number> {
    const key = [...breaches].sort().join('|');
    if (this.leakMemo && this.leakMemo.rev === this.revision && this.leakMemo.key === key) return this.leakMemo.out;
    const layout = this.enclosureLayout(breaches);
    const out = new Map<string, number>();
    for (const rid of layout.leaks.values()) {
      const anchor = layout.rooms[rid][0];
      out.set(anchor, (out.get(anchor) ?? 0) + 1);
    }
    this.leakMemo = { rev: this.revision, key, out };
    return out;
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
      walls: [...this.wallTiles].sort(),
      doorGroups: [...new Set(this.doorGroups.values())].map((g) => ({ squares: [...g.squares].sort(), airlock: g.airlock })),
      machines: [...this.machines]
        .sort()
        .map(([a, t]): MachineRecord => [a, t, this.facing.get(a) ?? 0, this.states.get(a) ?? MACHINES[t].defState]),
      cables: [...this.cables].sort(),
      pipes: [...this.pipes].sort(),
      co2Pipes: [...this.co2Pipes].sort(),
      brokenCables: [...this.brokenCables].sort(),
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
    for (const k of d.walls ?? []) if (!ship.floor.has(String(k))) ship.wallTiles.add(String(k));
    for (const g of d.doorGroups ?? []) {
      const group: DoorGroup = { squares: g.squares.map(String), airlock: !!g.airlock };
      for (const s of group.squares) ship.doorGroups.set(s, group);
    }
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
    for (const k of d.brokenCables ?? []) if (ship.cables.has(String(k))) ship.brokenCables.add(String(k));
    for (const v of d.orders ?? []) {
      const o = readOrder(v);
      if (o) ship.orders.set(orderId(o), o);
    }
    if (Array.isArray(d.crew)) {
      // Members get the defaults of newMember for the fields they lack
      const items: Record<number, Item> = {};
      const storage: Record<string, number[]> = {};
      for (const [k, v] of Object.entries(d.items ?? {})) items[Number(k)] = v as Item;
      for (const [k, v] of Object.entries(d.storage ?? {})) storage[k] = Array.isArray(v) ? v.map(Number) : [];
      const crew = d.crew.map((c) => ({ ...newMember(c.id, c.name, c.cell, c.bunk), ...c, conditions: migrateConditions(c.conditions) }));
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
    this.wallTiles.clear();
    this.doorGroups.clear();
    this.electroTarget.clear();
    this.condition.clear();
    this.culture.clear();
    this.orders.clear();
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
