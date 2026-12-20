// Machine catalog. A machine sits on an anchor cell and covers all cells
// within a radius (distance between cell centers). The radius is ≥ 0.6, so that an
// anchor is connected to its three neighbors.
//
// Power values in MW (starting values from the game design). Priority 1 = most important machine;
// it is the last one switched off when power runs short.
//
// Note: machine IDs and state values ('aus', 'bereit', 'aktiv') are stored in save files
// and must not be renamed.

import { cellKey, centroid, parseCell } from './grid';

export type MachineState = 'aus' | 'bereit' | 'aktiv';
export const MACHINE_STATES: MachineState[] = ['aus', 'bereit', 'aktiv'];

export interface MachineType {
  id: string;
  name: string;
  /** Room type this machine determines */
  roomType: string;
  radius: number;
  color: string;
  short: string;
  /** Base load in MW as soon as the machine is not "aus" (off) */
  base: number;
  /** Additional load in MW in state "aktiv" (active) */
  act: number;
  /** Priority: 1 = most important */
  prio: number;
  /** Life support: starts "aktiv" (active) by default */
  life?: boolean;
  /** Default state when placed */
  defState: MachineState;
}

export const MACHINES: Record<string, MachineType> = {
  konsole: { id: 'konsole', name: 'Command console', roomType: 'Bridge', radius: 0.6, color: '#7fd8ff', short: 'Console', base: 4, act: 6, prio: 2, defState: 'bereit' },
  sensor: { id: 'sensor', name: 'Sensor computer', roomType: 'Sensor room', radius: 0.6, color: '#7fb8ff', short: 'Sensor', base: 3, act: 8, prio: 3, defState: 'bereit' },
  reaktor: { id: 'reaktor', name: 'Reactor core', roomType: 'Reactor', radius: 1.6, color: '#4fd1ff', short: 'Reactor', base: 0, act: 0, prio: 1, defState: 'aktiv' },
  kuehler: { id: 'kuehler', name: 'Cooling loop', roomType: 'Reactor', radius: 0.6, color: '#9fe0ff', short: 'Cooler', base: 3, act: 0, prio: 1, defState: 'aktiv' },
  batterie: { id: 'batterie', name: 'Battery', roomType: 'Reactor', radius: 0.6, color: '#ffe27a', short: 'Battery', base: 0, act: 0, prio: 2, defState: 'aktiv' },
  triebwerk: { id: 'triebwerk', name: 'Engine', roomType: 'Engine room', radius: 1.0, color: '#ff8a3d', short: 'Engine', base: 5, act: 30, prio: 3, defState: 'aus' },
  koje: { id: 'koje', name: 'Bunk', roomType: 'Crew quarters', radius: 0.6, color: '#d7b6ff', short: 'Bunk', base: 2, act: 0, prio: 2, defState: 'bereit' },
  med: { id: 'med', name: 'Med bed', roomType: 'Sickbay', radius: 0.6, color: '#9df5c9', short: 'Med', base: 2, act: 6, prio: 2, defState: 'bereit' },
  labor: { id: 'labor', name: 'Research station', roomType: 'Laboratory', radius: 0.6, color: '#b48cff', short: 'Lab', base: 3, act: 10, prio: 4, defState: 'aus' },
  geschuetz: { id: 'geschuetz', name: 'Gun turret', roomType: 'Weapons system', radius: 0.8, color: '#ff5d5d', short: 'Turret', base: 2, act: 25, prio: 3, defState: 'aus' },
  algentank: { id: 'algentank', name: 'Algae tank', roomType: 'Algae center', radius: 0.9, color: '#5fe08a', short: 'Algae', base: 6, act: 0, prio: 1, life: true, defState: 'aktiv' },
  hydro: { id: 'hydro', name: 'Hydroponic bed', roomType: 'Food production', radius: 0.7, color: '#c8f06a', short: 'Bed', base: 6, act: 0, prio: 1, life: true, defState: 'aktiv' },
  schmelzer: { id: 'schmelzer', name: 'Ice melter', roomType: 'Water extraction', radius: 0.9, color: '#8fd3ff', short: 'Melter', base: 4, act: 8, prio: 2, life: true, defState: 'aktiv' },
  aufbereiter: { id: 'aufbereiter', name: 'Recycler', roomType: 'Recycling', radius: 1.0, color: '#e3c46a', short: 'Recycler', base: 5, act: 0, prio: 1, life: true, defState: 'aktiv' },
};

/** All cells that a machine of type `typeId` covers on the anchor. */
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

/** Load in MW that a machine draws in state `state`. */
export function machineLoad(typeId: string, state: MachineState): number {
  const t = MACHINES[typeId];
  if (!t || state === 'aus') return 0;
  return t.base + (state === 'aktiv' ? t.act : 0);
}
