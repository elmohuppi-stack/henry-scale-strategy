// Maschinenkatalog. Eine Maschine liegt auf einem Anker-Feld und belegt alle Felder
// in einem Radius (Abstand der Feldmittelpunkte). Der Radius ist ≥ 0,6, damit ein
// Anker mit seinen drei Nachbarn zusammenhängt.

import { cellKey, centroid, parseCell } from './grid';

export interface MachineType {
  id: string;
  name: string;
  /** Raumtyp, den diese Maschine bestimmt */
  roomType: string;
  radius: number;
  color: string;
  short: string;
}

export const MACHINES: Record<string, MachineType> = {
  konsole: { id: 'konsole', name: 'Kommandokonsole', roomType: 'Brücke', radius: 0.6, color: '#7fd8ff', short: 'Konsole' },
  sensor: { id: 'sensor', name: 'Sensorrechner', roomType: 'Sensorraum', radius: 0.6, color: '#7fb8ff', short: 'Sensor' },
  reaktor: { id: 'reaktor', name: 'Reaktorkern', roomType: 'Reaktor', radius: 1.6, color: '#4fd1ff', short: 'Reaktor' },
  triebwerk: { id: 'triebwerk', name: 'Triebwerk', roomType: 'Maschinenraum', radius: 1.0, color: '#ff8a3d', short: 'Triebwerk' },
  koje: { id: 'koje', name: 'Koje', roomType: 'Mannschaftsquartier', radius: 0.6, color: '#d7b6ff', short: 'Koje' },
  med: { id: 'med', name: 'Med-Liege', roomType: 'Krankenstation', radius: 0.6, color: '#9df5c9', short: 'Med' },
  labor: { id: 'labor', name: 'Forschungsstation', roomType: 'Labor', radius: 0.6, color: '#b48cff', short: 'Labor' },
  geschuetz: { id: 'geschuetz', name: 'Geschützturm', roomType: 'Waffensystem', radius: 0.8, color: '#ff5d5d', short: 'Geschütz' },
  algentank: { id: 'algentank', name: 'Algentank', roomType: 'Algenzentrum', radius: 0.9, color: '#5fe08a', short: 'Algen' },
  hydro: { id: 'hydro', name: 'Hydroponik-Beet', roomType: 'Nahrungsproduktion', radius: 0.7, color: '#c8f06a', short: 'Beet' },
  schmelzer: { id: 'schmelzer', name: 'Schmelzer', roomType: 'Wassergewinnung', radius: 0.9, color: '#8fd3ff', short: 'Schmelzer' },
  aufbereiter: { id: 'aufbereiter', name: 'Aufbereiter', roomType: 'Recycling', radius: 1.0, color: '#e3c46a', short: 'Aufbereiter' },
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
