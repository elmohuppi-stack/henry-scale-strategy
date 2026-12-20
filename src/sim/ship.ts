// Schiffsmodell: Bodenfelder, Wände, Türen, Maschinen, Leitungen und Rohre auf dem Dreiecksraster.
// Regeln:
//  - Hülle = jede Kante mit Boden auf genau einer Seite (automatisch, nicht gespeichert).
//  - Wände und Türen gibt es nur auf Innenkanten (Boden auf beiden Seiten),
//    und nie zwischen zwei Feldern derselben Maschine.
//  - Räume = zusammenhängende Bodenfelder, getrennt durch Wände und Türen.
//  - Maschinen liegen vollständig auf Boden, im selben Raum, ohne Überlappung.
//  - Raumtyp = Typ der häufigsten Maschine im Raum ("Leer", wenn keine da ist).
//  - Leitungen (Energie) und Rohre (Sauerstoff) liegen auf Bodenfeldern.

import { cellEdges, cellKey, EDGE_INDICES, edgeCells, edgeKey, neighbor, parseCell } from './grid';
import { MACHINES, machineCells, type MachineState } from './machines';

export const SHIP_FORMAT = 'raumschiff-dreieck';

/** Maschine im Speicherformat: [Anker, Typ, Blickrichtung 0–5, Zustand] */
export type MachineRecord = [string, string, number, MachineState];

export interface ShipData {
  format: typeof SHIP_FORMAT;
  version: 1 | 2 | 3;
  floor: string[];
  walls: string[];
  doors: string[];
  machines?: MachineRecord[] | [string, string][];
  cables?: string[];
  pipes?: string[];
}

export interface Room {
  id: number;
  cells: string[];
  doors: string[];
  /** Stabiler Schlüssel (kleinstes Feld) */
  anchor: string;
  /** Ankerfelder der Maschinen in diesem Raum */
  machines: string[];
  /** Raumtyp aus den Maschinen, "Leer" ohne Maschine */
  type: string;
}

export interface MachineInst {
  anchor: string;
  type: string;
  cells: string[];
  state: MachineState;
  /** Blickrichtung 0–5, entspricht den sechs Gitterrichtungen */
  facing: number;
}

export type EdgeKind = 'leer' | 'hülle' | 'offen' | 'wand' | 'tür';

interface Derived {
  rooms: Room[];
  byCell: Map<string, number>;
  occ: Map<string, string>;
  list: MachineInst[];
}

export class Ship {
  readonly floor = new Set<string>();
  readonly walls = new Set<string>();
  readonly doors = new Set<string>();
  /** Ankerfeld → Maschinentyp */
  readonly machines = new Map<string, string>();
  /** Ankerfeld → Zustand (Standard: Typ-Standard) */
  readonly states = new Map<string, MachineState>();
  /** Ankerfeld → Blickrichtung */
  readonly facing = new Map<string, number>();
  readonly cables = new Set<string>();
  readonly pipes = new Set<string>();
  revision = 0;
  private cache: Derived | null = null;

  private touch(): void {
    this.cache = null;
    this.revision++;
  }

  private derive(): Derived {
    return (this.cache ??= this.computeAll());
  }

  hasFloor(c: number, r: number): boolean {
    return this.floor.has(cellKey(c, r));
  }

  isInterior(edge: string): boolean {
    const [a, b] = edgeCells(edge);
    return this.hasFloor(...a) && this.hasFloor(...b);
  }

  edgeKind(edge: string): EdgeKind {
    const [a, b] = edgeCells(edge);
    const fa = this.hasFloor(...a), fb = this.hasFloor(...b);
    if (!fa && !fb) return 'leer';
    if (fa !== fb) return 'hülle';
    if (this.doors.has(edge)) return 'tür';
    if (this.walls.has(edge)) return 'wand';
    return 'offen';
  }

  private sharesMachine(edge: string): boolean {
    const [a, b] = edgeCells(edge);
    const occ = this.derive().occ;
    const x = occ.get(cellKey(...a));
    return x !== undefined && x === occ.get(cellKey(...b));
  }

  setFloor(c: number, r: number, on: boolean): boolean {
    const k = cellKey(c, r);
    if (on === this.floor.has(k)) return false;
    if (on) this.floor.add(k);
    else {
      const anchor = this.derive().occ.get(k);
      if (anchor !== undefined) this.dropMachine(anchor);
      this.floor.delete(k);
      this.cables.delete(k);
      this.pipes.delete(k);
      for (const e of cellEdges(c, r)) { this.walls.delete(e); this.doors.delete(e); }
    }
    this.touch();
    return true;
  }

  setWall(edge: string, on: boolean): boolean {
    if (on) {
      if (!this.isInterior(edge) || this.walls.has(edge) || this.sharesMachine(edge)) return false;
      this.walls.add(edge);
      this.doors.delete(edge);
    } else if (!this.walls.delete(edge)) return false;
    this.touch();
    return true;
  }

  setDoor(edge: string, on: boolean): boolean {
    if (on) {
      if (!this.isInterior(edge) || this.doors.has(edge) || this.sharesMachine(edge)) return false;
      this.doors.add(edge);
      this.walls.delete(edge);
    } else if (!this.doors.delete(edge)) return false;
    this.touch();
    return true;
  }

  /** Leitung (Energie) auf ein Feld legen oder entfernen. */
  setCable(cell: string, on: boolean): boolean {
    return this.setLayer(this.cables, cell, on);
  }

  /** Rohr (Sauerstoff) auf ein Feld legen oder entfernen. */
  setPipe(cell: string, on: boolean): boolean {
    return this.setLayer(this.pipes, cell, on);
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

  /** Blickrichtung 0–5 (je 60°). Die Fläche bleibt gleich, nur die Ausrichtung ändert sich. */
  setFacing(anchor: string, dir: number): boolean {
    const d = ((dir % 6) + 6) % 6;
    if (!this.machines.has(anchor) || this.facing.get(anchor) === d) return false;
    this.facing.set(anchor, d);
    this.touch();
    return true;
  }

  /** Grund, warum eine Maschine hier nicht passt, sonst null. */
  machineProblem(anchor: string, typeId: string): string | null {
    if (!MACHINES[typeId]) return 'Unbekannter Maschinentyp.';
    const cells = machineCells(typeId, anchor);
    const d = this.derive();
    for (const k of cells) if (!this.floor.has(k)) return 'Unter der Maschine fehlt Boden.';
    for (const k of cells) if (d.occ.has(k)) return 'Hier steht schon eine Maschine.';
    const roomOf = d.byCell.get(anchor);
    for (const k of cells) if (d.byCell.get(k) !== roomOf) return 'Die Maschine liegt über eine Wand oder Tür.';
    return null;
  }

  placeMachine(anchor: string, typeId: string, facing = 0): boolean {
    if (this.machineProblem(anchor, typeId) !== null) return false;
    this.machines.set(anchor, typeId);
    this.states.set(anchor, MACHINES[typeId].defState);
    this.facing.set(anchor, ((facing % 6) + 6) % 6);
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

  private dropMachine(anchor: string): void {
    this.machines.delete(anchor);
    this.states.delete(anchor);
    this.facing.delete(anchor);
  }

  machineAt(cell: string): MachineInst | undefined {
    const d = this.derive();
    const a = d.occ.get(cell);
    return a === undefined ? undefined : d.list.find((m) => m.anchor === a);
  }

  machineList(): MachineInst[] {
    return this.derive().list;
  }

  /** Alle Hüllenkanten. */
  hullEdges(): string[] {
    const out: string[] = [];
    for (const k of this.floor) {
      const [c, r] = parseCell(k);
      for (const e of EDGE_INDICES) if (!this.hasFloor(...neighbor(c, r, e))) out.push(edgeKey(c, r, e));
    }
    return out;
  }

  private computeAll(): Derived {
    const byCell = new Map<string, number>();
    const rooms: Room[] = [];
    for (const start of [...this.floor].sort()) {
      if (byCell.has(start)) continue;
      const id = rooms.length;
      const cells: string[] = [];
      const doors = new Set<string>();
      const stack = [start];
      byCell.set(start, id);
      while (stack.length) {
        const k = stack.pop()!;
        cells.push(k);
        const [c, r] = parseCell(k);
        for (const e of EDGE_INDICES) {
          const n = cellKey(...neighbor(c, r, e));
          if (!this.floor.has(n)) continue;
          const ek = edgeKey(c, r, e);
          if (this.doors.has(ek)) { doors.add(ek); continue; }
          if (this.walls.has(ek) || byCell.has(n)) continue;
          byCell.set(n, id);
          stack.push(n);
        }
      }
      rooms.push({ id, cells, doors: [...doors], anchor: start, machines: [], type: 'Leer' });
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
        counts.set(rt, (counts.get(rt) ?? 0) + 1);
      }
      let best = 0;
      for (const [name, n] of counts) if (n > best) { best = n; room.type = name; }
    }
    return { rooms, byCell, occ, list };
  }

  rooms(): Room[] {
    return this.derive().rooms;
  }

  roomAt(c: number, r: number): Room | undefined {
    const d = this.derive();
    const id = d.byCell.get(cellKey(c, r));
    return id === undefined ? undefined : d.rooms[id];
  }

  toJSON(): ShipData {
    return {
      format: SHIP_FORMAT,
      version: 3,
      floor: [...this.floor].sort(),
      walls: [...this.walls].sort(),
      doors: [...this.doors].sort(),
      machines: [...this.machines]
        .sort()
        .map(([a, t]): MachineRecord => [a, t, this.facing.get(a) ?? 0, this.states.get(a) ?? MACHINES[t].defState]),
      cables: [...this.cables].sort(),
      pipes: [...this.pipes].sort(),
    };
  }

  static fromJSON(data: unknown): Ship {
    const d = data as Partial<ShipData> | null;
    if (!d || d.format !== SHIP_FORMAT || ![1, 2, 3].includes(d.version as number)) {
      throw new Error('Keine gültige Schiffsdatei (Format oder Version passt nicht).');
    }
    const ship = new Ship();
    for (const k of d.floor ?? []) ship.floor.add(String(k));
    for (const k of d.walls ?? []) if (ship.isInterior(String(k))) ship.walls.add(String(k));
    for (const k of d.doors ?? []) if (ship.isInterior(String(k))) ship.doors.add(String(k));
    const used = new Set<string>();
    for (const rec of (d.machines ?? []) as unknown[][]) {
      const [anchor, type, dir, state] = rec as [string, string, number?, MachineState?];
      if (!MACHINES[type]) continue;
      const cells = machineCells(type, anchor);
      if (!cells.every((k) => ship.floor.has(k)) || cells.some((k) => used.has(k))) continue;
      for (const k of cells) used.add(k);
      ship.machines.set(anchor, type);
      ship.facing.set(anchor, typeof dir === 'number' ? dir : 0);
      ship.states.set(anchor, state ?? MACHINES[type].defState);
    }
    for (const k of d.cables ?? []) if (ship.floor.has(String(k))) ship.cables.add(String(k));
    for (const k of d.pipes ?? []) if (ship.floor.has(String(k))) ship.pipes.add(String(k));
    ship.touch();
    return ship;
  }

  clear(): void {
    this.floor.clear();
    this.walls.clear();
    this.doors.clear();
    this.machines.clear();
    this.states.clear();
    this.facing.clear();
    this.cables.clear();
    this.pipes.clear();
    this.touch();
  }
}
