// Maschinenkatalog. Eine Maschine liegt auf einem Anker-Feld und belegt alle Felder
// in einem Radius (Abstand der Feldmittelpunkte). Der Radius ist ≥ 0,6, damit ein
// Anker mit seinen drei Nachbarn zusammenhängt.
//
// Energiewerte in MW (Startwerte aus dem Spieldesign). Priorität 1 = wichtigste Maschine,
// sie wird bei Energiemangel als letzte abgeschaltet.

import { cellKey, centroid, parseCell } from './grid';

export type MachineState = 'aus' | 'bereit' | 'aktiv';
export const MACHINE_STATES: MachineState[] = ['aus', 'bereit', 'aktiv'];

export interface MachineType {
  id: string;
  name: string;
  /** Raumtyp, den diese Maschine bestimmt */
  roomType: string;
  radius: number;
  color: string;
  short: string;
  /** Grundlast in MW, sobald die Maschine nicht „aus“ ist */
  base: number;
  /** Zusatzlast in MW im Zustand „aktiv“ */
  act: number;
  /** Priorität: 1 = wichtigste */
  prio: number;
  /** Lebenserhaltung: startet standardmäßig „aktiv“ */
  life?: boolean;
  /** Standardzustand beim Setzen */
  defState: MachineState;
}

export const MACHINES: Record<string, MachineType> = {
  konsole: { id: 'konsole', name: 'Kommandokonsole', roomType: 'Brücke', radius: 0.6, color: '#7fd8ff', short: 'Konsole', base: 4, act: 6, prio: 2, defState: 'bereit' },
  sensor: { id: 'sensor', name: 'Sensorrechner', roomType: 'Sensorraum', radius: 0.6, color: '#7fb8ff', short: 'Sensor', base: 3, act: 8, prio: 3, defState: 'bereit' },
  reaktor: { id: 'reaktor', name: 'Reaktorkern', roomType: 'Reaktor', radius: 1.6, color: '#4fd1ff', short: 'Reaktor', base: 0, act: 0, prio: 1, defState: 'aktiv' },
  kuehler: { id: 'kuehler', name: 'Kühlschleife', roomType: 'Reaktor', radius: 0.6, color: '#9fe0ff', short: 'Kühler', base: 3, act: 0, prio: 1, defState: 'aktiv' },
  batterie: { id: 'batterie', name: 'Batterie', roomType: 'Reaktor', radius: 0.6, color: '#ffe27a', short: 'Akku', base: 0, act: 0, prio: 2, defState: 'aktiv' },
  triebwerk: { id: 'triebwerk', name: 'Triebwerk', roomType: 'Maschinenraum', radius: 1.0, color: '#ff8a3d', short: 'Triebwerk', base: 5, act: 30, prio: 3, defState: 'aus' },
  koje: { id: 'koje', name: 'Koje', roomType: 'Mannschaftsquartier', radius: 0.6, color: '#d7b6ff', short: 'Koje', base: 2, act: 0, prio: 2, defState: 'bereit' },
  med: { id: 'med', name: 'Med-Liege', roomType: 'Krankenstation', radius: 0.6, color: '#9df5c9', short: 'Med', base: 2, act: 6, prio: 2, defState: 'bereit' },
  labor: { id: 'labor', name: 'Forschungsstation', roomType: 'Labor', radius: 0.6, color: '#b48cff', short: 'Labor', base: 3, act: 10, prio: 4, defState: 'aus' },
  geschuetz: { id: 'geschuetz', name: 'Geschützturm', roomType: 'Waffensystem', radius: 0.8, color: '#ff5d5d', short: 'Geschütz', base: 2, act: 25, prio: 3, defState: 'aus' },
  algentank: { id: 'algentank', name: 'Algentank', roomType: 'Algenzentrum', radius: 0.9, color: '#5fe08a', short: 'Algen', base: 6, act: 0, prio: 1, life: true, defState: 'aktiv' },
  hydro: { id: 'hydro', name: 'Hydroponik-Beet', roomType: 'Nahrungsproduktion', radius: 0.7, color: '#c8f06a', short: 'Beet', base: 6, act: 0, prio: 1, life: true, defState: 'aktiv' },
  schmelzer: { id: 'schmelzer', name: 'Schmelzer', roomType: 'Wassergewinnung', radius: 0.9, color: '#8fd3ff', short: 'Schmelzer', base: 4, act: 8, prio: 2, life: true, defState: 'aktiv' },
  aufbereiter: { id: 'aufbereiter', name: 'Aufbereiter', roomType: 'Recycling', radius: 1.0, color: '#e3c46a', short: 'Aufbereiter', base: 5, act: 0, prio: 1, life: true, defState: 'aktiv' },
};

/** Alle Felder, die eine Maschine vom Typ `typeId` auf dem Anker belegt. */
export function machineCells(typeId: string, anchor: string): string[] {
  const t = MACHINES[typeId];
  if (!t) return [];
  const [ac, ar] = parseCell(anchor);
  const [ax, ay] = centroid(ac, ar);
  const out: string[] = [];
  for (let r = ar - 3; r <= ar + 3; r++) {
    for (let c = ac - 6; c <= ac + 6; c++) {
      const [x, y] = centroid(c, r);
      if (Math.hypot(x - ax, y - ay) <= t.radius + 1e-9) out.push(cellKey(c, r));
    }
  }
  return out;
}

/** Last in MW, die eine Maschine im Zustand `state` zieht. */
export function machineLoad(typeId: string, state: MachineState): number {
  const t = MACHINES[typeId];
  if (!t || state === 'aus') return 0;
  return t.base + (state === 'aktiv' ? t.act : 0);
}
