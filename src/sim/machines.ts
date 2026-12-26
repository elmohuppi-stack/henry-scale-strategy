// Machine catalog. A machine sits on an anchor square and covers whole squares (four triangles each)
// within a radius measured between square centers. Radius 0 = one square, 1.0 = a plus of five squares,
// 1.5 = a 3×3 block.
//
// Power values in MW (starting values from the game design). Priority 1 = most important machine;
// it is the last one switched off when power runs short.
//
// Note: machine IDs and state values ('aus', 'bereit', 'aktiv') are stored in save files
// and must not be renamed.

import { cellKey, parseCell } from './grid';

export type MachineState = 'aus' | 'bereit' | 'aktiv';
export const MACHINE_STATES: MachineState[] = ['aus', 'bereit', 'aktiv'];

export interface MachineType {
  id: string;
  name: string;
  /** Room type this machine determines; fittings such as lockers determine none */
  roomType?: string;
  /** Footprint radius in squares (distance between square centers) */
  radius: number;
  color: string;
  short: string;
  /** Base load in MW as soon as the machine is not "aus" (off) */
  base: number;
  /** Additional load in MW in state "aktiv" (active) */
  act: number;
  /** Priority: 1 = most important */
  prio: number;
  /** Condition lost per game day while active and powered (SM6 phase 3) */
  wear: number;
  /** Life support: starts "aktiv" (active) by default */
  life?: boolean;
  /** Default state when placed */
  defState: MachineState;
  /** Footprint as squares relative to the anchor, [di, dj]. Any size or shape. Without it: a circle of `radius`. */
  footprint?: [number, number][];
  /** Equipment storage (equipment framework E1): what it holds and what it does to it */
  storage?: StorageSpec;
}

/** A storage machine: holds item instances (docs/Equipment_framework_plan.md §4.7) */
export interface StorageSpec {
  slots: number;
  /** Tags of the items it takes; [] = anything wearable */
  accepts: string[];
  /** Refills worn-out air items from the O2 network (today's suit locker rule) */
  refillsAir?: boolean;
  /** Condition per game day for the items inside, while powered and the machine works */
  repairsPerDay?: number;
}

export const MACHINES: Record<string, MachineType> = {
  konsole: { id: 'konsole', name: 'Command console', roomType: 'Bridge', radius: 0, color: '#7fd8ff', short: 'Console', base: 4, act: 6, prio: 2, wear: 0.01, defState: 'bereit' },
  sensor: { id: 'sensor', name: 'Sensor computer', roomType: 'Sensor room', radius: 0, color: '#7fb8ff', short: 'Sensor', base: 3, act: 8, prio: 3, wear: 0.01, defState: 'bereit' },
  reaktor: { id: 'reaktor', name: 'Reactor core', roomType: 'Reactor', radius: 1.5, color: '#4fd1ff', short: 'Reactor', base: 0, act: 0, prio: 1, wear: 0.02, defState: 'aktiv' },
  kuehler: { id: 'kuehler', name: 'Cooling loop', roomType: 'Reactor', radius: 0, color: '#9fe0ff', short: 'Cooler', base: 3, act: 0, prio: 1, wear: 0.03, defState: 'aktiv' },
  batterie: { id: 'batterie', name: 'Battery', roomType: 'Reactor', radius: 0, color: '#ffe27a', short: 'Battery', base: 0, act: 0, prio: 2, wear: 0.01, defState: 'aktiv' },
  triebwerk: { id: 'triebwerk', name: 'Engine', roomType: 'Engine room', radius: 1.0, color: '#ff8a3d', short: 'Engine', base: 5, act: 30, prio: 3, wear: 0.02, defState: 'aus' },
  koje: { id: 'koje', name: 'Bunk', roomType: 'Crew quarters', radius: 0, color: '#d7b6ff', short: 'Bunk', base: 2, act: 0, prio: 2, wear: 0.005, defState: 'bereit', footprint: [[0, 0], [1, 0]] },
  med: { id: 'med', name: 'Med bed', roomType: 'Sickbay', radius: 0, color: '#9df5c9', short: 'Med', base: 2, act: 6, prio: 2, wear: 0.01, defState: 'bereit',
    footprint: [[0, 0], [1, 0]] },
  labor: { id: 'labor', name: 'Research station', roomType: 'Laboratory', radius: 0, color: '#b48cff', short: 'Lab', base: 3, act: 10, prio: 4, wear: 0.01, defState: 'aus' },
  geschuetz: { id: 'geschuetz', name: 'Gun turret', roomType: 'Weapons system', radius: 0, color: '#ff5d5d', short: 'Turret', base: 2, act: 25, prio: 3, wear: 0.01, defState: 'aus' },
  algentank: { id: 'algentank', name: 'Algae tank', roomType: 'Algae center', radius: 1.0, color: '#5fe08a', short: 'Algae', base: 6, act: 0, prio: 1, wear: 0.02, life: true, defState: 'aktiv' },
  hydro: { id: 'hydro', name: 'Hydroponic bed', roomType: 'Food production', radius: 1.0, color: '#c8f06a', short: 'Bed', base: 6, act: 0, prio: 1, wear: 0.02, life: true, defState: 'aktiv' },
  schmelzer: { id: 'schmelzer', name: 'Ice melter', roomType: 'Water extraction', radius: 1.0, color: '#8fd3ff', short: 'Melter', base: 4, act: 8, prio: 2, wear: 0.03, life: true, defState: 'aktiv' },
  aufbereiter: { id: 'aufbereiter', name: 'Recycler', roomType: 'Recycling', radius: 1.0, color: '#e3c46a', short: 'Recycler', base: 5, act: 0, prio: 1, wear: 0.05, life: true, defState: 'aktiv' },
  // Injects oxygen from the O2 tanks into the room it stands in when the room runs low. Needs power, an air pump on its pipe network.
  o2auslass: { id: 'o2auslass', name: 'Oxygen outlet', roomType: 'Air outlet', radius: 0, color: '#7fe6ff', short: 'O2 out', base: 0.1, act: 0, prio: 1, wear: 0.01, life: true, defState: 'aktiv' },
  // Extracts oxygen from the room into the O2 tanks when the room has too much. Needs power, an air pump on its O2 pipes.
  o2ansaug: { id: 'o2ansaug', name: 'Oxygen intake', roomType: 'Air outlet', radius: 0, color: '#9ff0ff', short: 'O2 in', base: 0.1, act: 0, prio: 1, wear: 0.01, life: true, defState: 'aktiv' },
  // Injects CO2 from the CO2 tanks into the room (the algae center). Needs power, an air pump on its CO2 pipes.
  co2einlass: { id: 'co2einlass', name: 'CO2 inlet', roomType: 'Air outlet', radius: 0, color: '#c7b6ff', short: 'CO2 out', base: 0.1, act: 0, prio: 1, wear: 0.01, life: true, defState: 'aktiv' },
  // Extracts CO2 from the room into the CO2 tanks when the room has too much. Needs power, an air pump on its CO2 pipes.
  co2ansaug: { id: 'co2ansaug', name: 'CO2 intake', roomType: 'Air outlet', radius: 0, color: '#9d8cd6', short: 'CO2 in', base: 0.1, act: 0, prio: 1, wear: 0.01, life: true, defState: 'aktiv' },
  // Storage tanks. No power; they only hold gas and are filled and emptied by the vents on their pipe network.
  o2tank: { id: 'o2tank', name: 'O2 tank', roomType: 'Recycling', radius: 0, color: '#bfe9ff', short: 'O2 tank', base: 0, act: 0, prio: 1, wear: 0.005, life: false, defState: 'aktiv' },
  co2tank: { id: 'co2tank', name: 'CO2 tank', roomType: 'Recycling', radius: 0, color: '#a99be0', short: 'CO2 tank', base: 0, act: 0, prio: 1, wear: 0.005, life: false, defState: 'aktiv' },
  // Holds two full EVA sets when built; a powered locker refills their air and repairs them (SM6 phase 6; equipment E1, E2)
  anzugspind: {
    id: 'anzugspind', name: 'Suit locker', radius: 0, color: '#4fd1ff', short: 'Suits', base: 0.5, act: 0, prio: 2, wear: 0.01, defState: 'aktiv',
    storage: { slots: 8, accepts: ['eva'], refillsAir: true, repairsPerDay: 0.2 },
  },
  // Equipment storage for everyday clothes (equipment framework E3): no power, no room type
  kleiderschrank: {
    id: 'kleiderschrank', name: 'Wardrobe', radius: 0, color: '#b89a6a', short: 'Wardrobe', base: 0, act: 0, prio: 4, wear: 0.005, defState: 'bereit',
    storage: { slots: 16, accepts: [] },
  },
  // Opens a room to space when set open (its room loses its air). Stands against the outer hull (SM6 phase 10)
  notventil: { id: 'notventil', name: 'Emergency vent', radius: 0, color: '#ff8a3d', short: 'Vent', base: 0.2, act: 0, prio: 1, wear: 0.005, defState: 'aktiv' },
  // Splits water into O2 for the O2 tanks of its network, up to a fill target. Plus-shaped, five squares (SM6 phase 8)
  elektrolyse: {
    id: 'elektrolyse', name: 'Electrolyser', roomType: 'Recycling', radius: 1, color: '#9fe0ff', short: 'Electro',
    base: 0, act: 6, prio: 4, wear: 0.03, life: true, defState: 'aktiv',
    footprint: [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]],
  },
  // Moves the gas of both pipe networks. Without a powered, active pump on a network, its vents do nothing.
  luftpumpe: { id: 'luftpumpe', name: 'Air pump', roomType: 'Recycling', radius: 0, color: '#d8e6f0', short: 'Pump', base: 2, act: 3, prio: 1, wear: 0.03, life: true, defState: 'aktiv' },
  // Seals a breached room against injection (the gas is kept) while it works; on both gas networks. Needs power.
  terminal: { id: 'terminal', name: 'System Terminal', roomType: 'Recycling', radius: 0, color: '#ffd27f', short: 'Terminal', base: 1, act: 1, prio: 1, wear: 0.01, life: true, defState: 'aktiv' },
  // Buries a corpse brought to it by the crew and ends its decay. Needs power.
  sarkophag: { id: 'sarkophag', name: 'Sarcophagus', roomType: 'Burial', radius: 0, color: '#a8a39a', short: 'Sarc.', base: 2, act: 3, prio: 3, wear: 0.01, defState: 'bereit' },
  // Pressure pump of the airlock room: corpses brought into the room are jettisoned. Needs power.
  schleuse: { id: 'schleuse', name: 'Pressure pump', roomType: 'Airlock', radius: 0, color: '#c7d3e0', short: 'Pump', base: 1, act: 4, prio: 3, wear: 0.02, defState: 'bereit' },
};

/** All triangles that a machine of type `typeId` covers on its anchor square. */
export function machineCells(typeId: string, anchor: string): string[] {
  const t = MACHINES[typeId];
  if (!t) return [];
  const [ai, aj] = parseCell(anchor);
  if (t.footprint) return squareCells(ai, aj, t.footprint);
  const R = Math.ceil(t.radius);
  const squares: [number, number][] = [];
  for (let j = aj - R; j <= aj + R; j++) {
    for (let i = ai - R; i <= ai + R; i++) {
      if (Math.hypot(i - ai, j - aj) <= t.radius + 1e-9) squares.push([i, j]);
    }
  }
  return squares.flatMap(([i, j]) => [0, 1, 2, 3].map((d) => cellKey(i, j, d)));
}

/** All four triangles of each square in a footprint, given as offsets from the anchor square. */
export function squareCells(ai: number, aj: number, offsets: readonly [number, number][]): string[] {
  return offsets.flatMap(([di, dj]) => [0, 1, 2, 3].map((d) => cellKey(ai + di, aj + dj, d)));
}

/** Load in MW that a machine draws in state `state`. */
export function machineLoad(typeId: string, state: MachineState): number {
  const t = MACHINES[typeId];
  if (!t || state === 'aus') return 0;
  return t.base + (state === 'aktiv' ? t.act : 0);
}
