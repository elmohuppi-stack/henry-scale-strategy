// Schiffsmodell: Bodenfelder, Wände und Türen auf dem Dreiecksraster.
// Regeln:
//  - Hülle = jede Kante mit Boden auf genau einer Seite (automatisch, nicht gespeichert).
//  - Wände und Türen gibt es nur auf Innenkanten (Boden auf beiden Seiten).
//  - Räume = zusammenhängende Bodenfelder, getrennt durch Wände und Türen.

import { cellEdges, cellKey, EDGE_INDICES, edgeCells, edgeKey, neighbor, parseCell } from './grid';

export const SHIP_FORMAT = 'raumschiff-dreieck';

export interface ShipData {
  format: typeof SHIP_FORMAT;
  version: 1;
  floor: string[];
  walls: string[];
  doors: string[];
}

export interface Room {
  id: number;
  cells: string[];
  doors: string[];
  /** Stabiler Schlüssel (kleinstes Feld), z. B. für Farben */
  anchor: string;
}

export type EdgeKind = 'leer' | 'hülle' | 'offen' | 'wand' | 'tür';

export class Ship {
  readonly floor = new Set<string>();
  readonly walls = new Set<string>();
  readonly doors = new Set<string>();
  revision = 0;
  private roomCache: { rooms: Room[]; byCell: Map<string, number> } | null = null;

  private touch(): void {
    this.roomCache = null;
    this.revision++;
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

  setFloor(c: number, r: number, on: boolean): boolean {
    const k = cellKey(c, r);
    if (on === this.floor.has(k)) return false;
    if (on) this.floor.add(k);
    else {
      this.floor.delete(k);
      for (const e of cellEdges(c, r)) { this.walls.delete(e); this.doors.delete(e); }
    }
    this.touch();
    return true;
  }

  setWall(edge: string, on: boolean): boolean {
    if (on) {
      if (!this.isInterior(edge) || this.walls.has(edge)) return false;
      this.walls.add(edge);
      this.doors.delete(edge);
    } else if (!this.walls.delete(edge)) return false;
    this.touch();
    return true;
  }

  setDoor(edge: string, on: boolean): boolean {
    if (on) {
      if (!this.isInterior(edge) || this.doors.has(edge)) return false;
      this.doors.add(edge);
      this.walls.delete(edge);
    } else if (!this.doors.delete(edge)) return false;
    this.touch();
    return true;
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

  private computeRooms(): { rooms: Room[]; byCell: Map<string, number> } {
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
      rooms.push({ id, cells, doors: [...doors], anchor: start });
    }
    return { rooms, byCell };
  }

  rooms(): Room[] {
    return (this.roomCache ??= this.computeRooms()).rooms;
  }

  roomAt(c: number, r: number): Room | undefined {
    const cache = (this.roomCache ??= this.computeRooms());
    const id = cache.byCell.get(cellKey(c, r));
    return id === undefined ? undefined : cache.rooms[id];
  }

  toJSON(): ShipData {
    return {
      format: SHIP_FORMAT,
      version: 1,
      floor: [...this.floor].sort(),
      walls: [...this.walls].sort(),
      doors: [...this.doors].sort(),
    };
  }

  static fromJSON(data: unknown): Ship {
    const d = data as Partial<ShipData> | null;
    if (!d || d.format !== SHIP_FORMAT || d.version !== 1) throw new Error('Keine gültige Schiffsdatei (Format oder Version passt nicht).');
    const ship = new Ship();
    for (const k of d.floor ?? []) ship.floor.add(String(k));
    for (const k of d.walls ?? []) if (ship.isInterior(String(k))) ship.walls.add(String(k));
    for (const k of d.doors ?? []) if (ship.isInterior(String(k))) ship.doors.add(String(k));
    ship.touch();
    return ship;
  }

  clear(): void {
    this.floor.clear(); this.walls.clear(); this.doors.clear();
    this.touch();
  }
}
