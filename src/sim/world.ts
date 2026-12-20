// Simulation: Energienetz, Sauerstoff, Wasser- und Nahrungskreislauf, Luftdruck.
// Ohne Darstellung. Zeit in Sekunden. Ein Spieltag sind DAY_SECONDS Sekunden.
// Alle Zahlen hier sind Platzhalter zum Ausprobieren, nicht Werte aus einer Quelle.
//
// Regeln:
//  - Energie und Sauerstoff laufen nur über Leitungen bzw. Rohre und die Maschinen selbst.
//    Wände stoppen sie nicht: Ein Kabel darf durch eine Wand gehen. Wer ein Kabel entfernt,
//    trennt den Stromkreis.
//  - Der Reaktor liefert nur, wenn im selben Raum eine Kühlschleife steht.
//  - Bei Mangel wird nach Priorität abgeschaltet (Priorität 4 zuerst, 1 zuletzt).
//    Akkus füllen die Lücke, bis sie leer sind.
//  - Luft gleicht sich zwischen Nachbarfeldern aus. Türen schließen sich bei großem Druckunterschied.
//  - Lecks an der Hülle lassen die Luft am Feld entweichen.

import { cellKey, EDGE_INDICES, edgeCells, edgeKey, neighbor, parseCell } from './grid';
import { MACHINES, machineLoad, type MachineState } from './machines';
import type { MachineInst, Ship } from './ship';

export const DAY_SECONDS = 60;
export const DT = 0.1;
/** Besatzung (fest, bis M5) */
export const CREW = 9;
export const REACTOR_MW = 120;
/** Speicherkapazität eines Akkus in MWs (Megawattsekunden) */
export const BATTERY_MWS = 200;
/** Platzhalter: Sauerstoffverbrauch je Person und Tag, in Prozent pro Feld */
export const AIR_PER_PERSON_DAY = 0.5;
/** Platzhalter: Sauerstoffproduktion je laufendem Algentank und Tag, in Prozent pro Rohrfeld */
export const ALGAE_O2_PER_DAY = 3;
export const ALGAE_WATER_PER_DAY = 0.5;
export const HYDRO_FOOD_PER_DAY = 3;
export const HYDRO_WATER_PER_DAY = 1;
export const SMELT_L_PER_DAY = 40;
export const WATER_PER_PERSON_DAY = 3;
export const FOOD_PER_PERSON_DAY = 1;
/** Anteil des Wassers, der im Recycling zurückkommt */
export const RECYCLE_RATE = 0.85;
/** Luftverlust an einem Leck in Prozent pro Sekunde */
export const BREACH_LOSS = 20;
/** Tür schließt, wenn der Druckunterschied größer ist (in Prozentpunkten) */
export const DOOR_CLOSE_DIFF = 30;
/** Ausgleich zwischen Nachbarfeldern pro Sekunde */
const DIFF_K = 0.5;
const START_WATER = 600;
const START_ICE = 1200;
const START_FOOD = CREW * 60;

export interface SimState {
  /** Spielzeit in Sekunden */
  time: number;
  water: number;
  ice: number;
  food: number;
  /** Luftdruck in Prozent je Bodenfeld */
  air: Record<string, number>;
  /** Ladung der Akkus in MWs je Ankerfeld */
  charge: Record<string, number>;
  /** Lecks: Hüllenkanten, durch die Luft entweicht */
  breaches: string[];
  /** Geglätteter Wasser-Nettoverbrauch in Litern pro Tag (negativ = Verlust) */
  waterRate: number;
}

export interface Report {
  day: number;
  /** Maschinen mit Strom, die laufen sollen */
  powered: Set<string>;
  /** Maschinen, die laufen sollen, aber ohne Strom sind */
  unpowered: Set<string>;
  supplyMW: number;
  demandMW: number;
  closedDoors: number;
  avgAir: number;
  water: number;
  ice: number;
  food: number;
  foodDays: number;
  waterDays: number;
  warnings: string[];
}

export function createSim(ship: Ship): SimState {
  const sim: SimState = { time: 0, water: START_WATER, ice: START_ICE, food: START_FOOD, air: {}, charge: {}, breaches: [], waterRate: 0 };
  syncSim(ship, sim);
  return sim;
}

/** Gleicht Luft, Akkus und Lecks mit dem Schiff ab (nach Änderungen am Bau). */
export function syncSim(ship: Ship, sim: SimState): void {
  for (const k of ship.floor) if (sim.air[k] === undefined) sim.air[k] = 100;
  for (const k of Object.keys(sim.air)) if (!ship.floor.has(k)) delete sim.air[k];
  const bats = new Set([...ship.machines].filter(([, t]) => t === 'batterie').map(([a]) => a));
  for (const a of bats) if (sim.charge[a] === undefined) sim.charge[a] = 0;
  for (const a of Object.keys(sim.charge)) if (!bats.has(a)) delete sim.charge[a];
  const hull = new Set(ship.hullEdges());
  sim.breaches = sim.breaches.filter((e) => hull.has(e));
}

/** Legt ein Leck an einer zufälligen Hüllenkante an. Liefert die Kante oder null. */
export function breachRandom(ship: Ship, sim: SimState, rng: () => number = Math.random): string | null {
  const hull = ship.hullEdges().filter((e) => !sim.breaches.includes(e));
  if (!hull.length) return null;
  const e = hull[Math.floor(rng() * hull.length)];
  sim.breaches.push(e);
  return e;
}

export function sealBreaches(sim: SimState): void {
  sim.breaches = [];
}

/**
 * Zusammenhängende Gruppen von Feldern aus `cond`. Verbunden wird über Kanten,
 * unabhängig von Wänden (siehe Kopfkommentar).
 */
function groups(cond: Set<string>): Map<string, number> {
  const comp = new Map<string, number>();
  let id = 0;
  for (const start of cond) {
    if (comp.has(start)) continue;
    comp.set(start, id);
    const stack = [start];
    while (stack.length) {
      const k = stack.pop()!;
      const [c, r] = parseCell(k);
      for (const e of EDGE_INDICES) {
        const n = cellKey(...neighbor(c, r, e));
        if (!cond.has(n) || comp.has(n)) continue;
        comp.set(n, id);
        stack.push(n);
      }
    }
    id++;
  }
  return comp;
}

/** Eine Kühlschleife im selben Raum, die nicht aus ist. */
function hasCooler(ship: Ship, m: MachineInst): boolean {
  const room = ship.roomAt(...parseCell(m.anchor));
  return !!room && room.machines.some((a) => {
    const x = ship.machineAt(a);
    return x?.type === 'kuehler' && x.state !== 'aus';
  });
}

/** Ein Simulationsschritt der Länge dt (Sekunden). */
export function stepSim(ship: Ship, sim: SimState, dt = DT): Report {
  syncSim(ship, sim);
  const warnings: string[] = [];
  const insts = ship.machineList();

  // ---------- Energie ----------
  const condE = new Set<string>(ship.cables);
  for (const m of insts) for (const k of m.cells) condE.add(k);
  const compE = groups(condE);
  const netE = new Map<number, MachineInst[]>();
  for (const m of insts) {
    const id = compE.get(m.anchor);
    if (id !== undefined) (netE.get(id) ?? netE.set(id, []).get(id)!).push(m);
  }
  const powered = new Set<string>();
  const unpowered = new Set<string>();
  let supplyTotal = 0;
  let demandTotal = 0;
  for (const members of netE.values()) {
    let supply = 0;
    const consumers: MachineInst[] = [];
    const bats: MachineInst[] = [];
    for (const m of members) {
      if (m.type === 'reaktor') {
        if (m.state === 'aus') continue;
        if (hasCooler(ship, m)) supply += REACTOR_MW;
        else warnings.push('Reaktor ohne Kühlschleife im Raum liefert keinen Strom.');
      } else if (m.type === 'batterie') {
        bats.push(m);
      } else if (machineLoad(m.type, m.state) > 0) {
        consumers.push(m);
      }
    }
    const stored = bats.reduce((s, b) => s + (sim.charge[b.anchor] ?? 0), 0);
    let demand = consumers.reduce((s, m) => s + machineLoad(m.type, m.state), 0);
    const available = supply + stored / dt;
    // Abschalten: hohe Prioritätszahl zuerst, dann nach Ankerfeld für Stabilität
    const order = [...consumers].sort((a, b) => MACHINES[b.type].prio - MACHINES[a.type].prio || (a.anchor < b.anchor ? -1 : 1));
    const shed = new Set<string>();
    for (const m of order) {
      if (demand <= available) break;
      demand -= machineLoad(m.type, m.state);
      shed.add(m.anchor);
    }
    for (const m of consumers) (shed.has(m.anchor) ? unpowered : powered).add(m.anchor);
    supplyTotal += supply;
    demandTotal += demand;

    // Energiefluss: erst Erzeugung, Rest aus Akkus; Überschuss lädt Akkus
    const net = demand - supply;
    if (net > 0) {
      let need = net * dt;
      for (const b of bats) {
        const take = Math.min(sim.charge[b.anchor] ?? 0, need);
        sim.charge[b.anchor] = (sim.charge[b.anchor] ?? 0) - take;
        need -= take;
      }
    } else {
      let surplus = -net * dt;
      for (const b of bats) {
        const add = Math.min(BATTERY_MWS - (sim.charge[b.anchor] ?? 0), surplus);
        sim.charge[b.anchor] = (sim.charge[b.anchor] ?? 0) + add;
        surplus -= add;
      }
    }
  }

  // ---------- Wasser, Nahrung, Eis ----------
  const crewWater = (CREW * WATER_PER_PERSON_DAY * dt) / DAY_SECONDS;
  const crewFood = (CREW * FOOD_PER_PERSON_DAY * dt) / DAY_SECONDS;
  const waterBefore = sim.water;
  sim.water -= crewWater;
  sim.food -= crewFood;
  if (insts.some((m) => m.type === 'aufbereiter' && m.state === 'aktiv' && powered.has(m.anchor))) {
    sim.water += crewWater * RECYCLE_RATE;
  }
  for (const m of insts) {
    if (!powered.has(m.anchor) || m.state !== 'aktiv') continue;
    if (m.type === 'hydro') {
      sim.food += (HYDRO_FOOD_PER_DAY * dt) / DAY_SECONDS;
      sim.water -= (HYDRO_WATER_PER_DAY * dt) / DAY_SECONDS;
    } else if (m.type === 'algentank') {
      sim.water -= (ALGAE_WATER_PER_DAY * dt) / DAY_SECONDS;
    } else if (m.type === 'schmelzer') {
      const amt = Math.min(sim.ice, (SMELT_L_PER_DAY * dt) / DAY_SECONDS);
      sim.ice -= amt;
      sim.water += amt;
    }
  }
  sim.water = Math.max(0, sim.water);
  sim.food = Math.max(0, sim.food);
  sim.ice = Math.max(0, sim.ice);
  const instantRate = ((sim.water - waterBefore) / dt) * DAY_SECONDS;
  sim.waterRate = sim.waterRate * 0.95 + instantRate * 0.05;

  // ---------- Sauerstoff: Rohre, Verbrauch, Lecks, Ausgleich, Schotts ----------
  const condO = new Set<string>(ship.pipes);
  for (const m of insts) if (m.type === 'algentank') for (const k of m.cells) condO.add(k);
  const compO = groups(condO);
  const pipesOf = new Map<number, string[]>();
  for (const k of ship.pipes) {
    const id = compO.get(k);
    if (id !== undefined) (pipesOf.get(id) ?? pipesOf.set(id, []).get(id)!).push(k);
  }
  const producing = new Map<number, number>();
  for (const m of insts) {
    if (m.type !== 'algentank' || m.state !== 'aktiv' || !powered.has(m.anchor)) continue;
    const id = compO.get(m.anchor);
    if (id !== undefined) producing.set(id, (producing.get(id) ?? 0) + 1);
  }

  const air = sim.air;
  const keys = Object.keys(air);
  const consumePerCell = (CREW * AIR_PER_PERSON_DAY * dt) / DAY_SECONDS;
  for (const k of keys) air[k] = Math.max(0, air[k] - consumePerCell);
  for (const [id, n] of producing) {
    const add = (n * ALGAE_O2_PER_DAY * dt) / DAY_SECONDS;
    for (const k of pipesOf.get(id) ?? []) air[k] = Math.min(100, air[k] + add);
  }
  for (const e of sim.breaches) {
    const [a, b] = edgeCells(e);
    const inside = ship.hasFloor(...a) ? a : b;
    const k = cellKey(...inside);
    if (air[k] !== undefined) air[k] = Math.max(0, air[k] - BREACH_LOSS * dt);
  }
  const delta = new Map<string, number>();
  let closedDoors = 0;
  for (const k of keys) {
    const [c, r] = parseCell(k);
    for (const e of EDGE_INDICES) {
      const nk = cellKey(...neighbor(c, r, e));
      if (!ship.floor.has(nk) || nk < k) continue;
      const ek = edgeKey(c, r, e);
      if (ship.walls.has(ek)) continue;
      const diff = air[nk] - air[k];
      if (ship.doors.has(ek) && Math.abs(diff) > DOOR_CLOSE_DIFF) { closedDoors++; continue; }
      const f = diff * DIFF_K * dt;
      delta.set(k, (delta.get(k) ?? 0) + f);
      delta.set(nk, (delta.get(nk) ?? 0) - f);
    }
  }
  for (const [k, d] of delta) air[k] = Math.min(100, Math.max(0, air[k] + d));
  const avgAir = keys.length ? keys.reduce((s, k) => s + air[k], 0) / keys.length : 0;

  // ---------- Zeit und Berichte ----------
  sim.time += dt;
  const waterDays = sim.waterRate < -0.01 ? sim.water / -sim.waterRate : Infinity;
  const foodDays = sim.food / (CREW * FOOD_PER_PERSON_DAY);

  if (sim.breaches.length) warnings.push(`${sim.breaches.length} Leck(s) an der Hülle.`);
  if (closedDoors) warnings.push(`${closedDoors} Schott(e) geschlossen (Druckunterschied).`);
  for (const a of unpowered) {
    const t = ship.machines.get(a);
    if (t) warnings.push(`${MACHINES[t].name} ohne Strom.`);
  }
  if (avgAir < 40) warnings.push('Luft unter 40 %.');
  if (waterDays < 10) warnings.push('Wasser reicht unter 10 Tage.');

  return {
    day: Math.floor(sim.time / DAY_SECONDS) + 1,
    powered,
    unpowered,
    supplyMW: supplyTotal,
    demandMW: demandTotal,
    closedDoors,
    avgAir,
    water: sim.water,
    ice: sim.ice,
    food: sim.food,
    foodDays,
    waterDays,
    warnings: [...new Set(warnings)],
  };
}

export function stateLabel(s: MachineState): string {
  return s === 'aus' ? 'Aus' : s === 'bereit' ? 'Bereitschaft' : 'Aktiv';
}
