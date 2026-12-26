// The run's state, saved with the ship (M1, Main menu plan §5.1). The ship and the crew roster are saved by
// ship.toJSON(); this file holds what createSim would otherwise reset: the clock, the stocks, the air, the events in
// progress and the random-number position. Derived values (powered, roomOf, notes, vacuum, ...) are not saved: the
// next syncSim and step rebuild them.

import type { Ship } from './ship';
import type { SimState } from './world';
import { syncSim } from './world';
import { rngState, seeded, type Rng } from './rng';
import type { AirlockState } from './airlock';

export interface SimSnapshot {
  time: number;
  water: number;
  wastewater: number;
  biomass: number;
  ice: number;
  food: number;
  waterRate: number;
  lastDay: number;
  /** Air per closed room, keyed by the room's anchor */
  o2: Record<string, number>;
  co2: Record<string, number>;
  tanks: Record<string, number>;
  tankGas: Record<string, 'o2' | 'co2'>;
  ventOn: Record<string, boolean>;
  charge: Record<string, number>;
  /** Breaches (wall squares) */
  breaches: string[];
  /** Rooms in vacuum as of the last step, so a load does not log them again */
  vacuumSeen: string[];
  /** Ice chunks drifting around the ship, and the counters for new ones */
  chunks: SimState['chunks'];
  nextChunkAt: number;
  nextChunkId: number;
  /** Airlock cycles and open doors, electrolysers, burn timers */
  airlocks: Record<string, AirlockState>;
  airlockOpen: string[];
  electroOn: Record<string, boolean>;
  electroWant: Record<string, boolean>;
  burnAcc: Record<number, number>;
  /** Memory of what was already reported, so a load does not repeat every log entry */
  issueOn: Record<string, boolean>;
  issueLogAt: Record<string, number>;
  warnSeen: string[];
  seenCond: Record<string, number>;
  /** Seconds each machine has gone without what it needs (decides when a machine fails) */
  starve: Record<string, number>;
  /** Position of the random generator, or null when it is not a seeded one */
  rng: number | null;
}

/** The run state of a simulation, as plain data. */
export function snapshotSim(sim: SimState): SimSnapshot {
  return {
    time: sim.time, water: sim.water, wastewater: sim.wastewater, biomass: sim.biomass, ice: sim.ice, food: sim.food,
    waterRate: sim.waterRate, lastDay: sim.lastDay,
    o2: { ...sim.o2 }, co2: { ...sim.co2 }, tanks: { ...sim.tanks }, tankGas: { ...sim.tankGas },
    ventOn: { ...sim.ventOn }, charge: { ...sim.charge }, breaches: [...sim.breaches], vacuumSeen: [...(sim.vacuumSeen ?? [])],
    chunks: sim.chunks.map((c) => ({ ...c })), nextChunkAt: sim.nextChunkAt, nextChunkId: sim.nextChunkId,
    airlocks: JSON.parse(JSON.stringify(sim.airlocks)), airlockOpen: [...sim.airlockOpen],
    electroOn: { ...sim.electroOn }, electroWant: { ...sim.electroWant }, burnAcc: { ...(sim.burnAcc ?? {}) },
    issueOn: { ...sim.issueOn }, issueLogAt: { ...sim.issueLogAt }, warnSeen: [...sim.warnSeen], seenCond: { ...sim.seenCond },
    starve: { ...sim.starve },
    rng: rngState(sim.rng),
  };
}

/**
 * Puts a snapshot into a simulation made by createSim for the same ship (the ship must come from the same save).
 * Gas for a room whose anchor no longer exists is dropped; a room missing from the snapshot keeps the standard air
 * that createSim gave it. Returns the number of rooms left without saved air (for a console warning).
 */
export function restoreSim(ship: Ship, sim: SimState, snap: SimSnapshot): number {
  sim.time = snap.time; sim.water = snap.water; sim.wastewater = snap.wastewater; sim.biomass = snap.biomass;
  sim.ice = snap.ice; sim.food = snap.food; sim.waterRate = snap.waterRate; sim.lastDay = snap.lastDay;
  const rooms = new Set(ship.rooms().map((r) => r.anchor));
  let missing = 0;
  for (const a of rooms) if (!(a in snap.o2)) missing++;
  // Rooms the snapshot does not know keep the standard air from createSim; rooms that no longer exist are dropped
  const keep = (base: Record<string, number>, saved: Record<string, number>): Record<string, number> => ({
    ...Object.fromEntries(Object.entries(base).filter(([a]) => rooms.has(a) && !(a in saved))),
    ...Object.fromEntries(Object.entries(saved).filter(([a]) => rooms.has(a))),
  });
  sim.o2 = keep(sim.o2, snap.o2);
  sim.co2 = keep(sim.co2, snap.co2);
  sim.tanks = { ...snap.tanks };
  sim.tankGas = { ...snap.tankGas };
  sim.ventOn = { ...snap.ventOn };
  sim.charge = { ...snap.charge };
  sim.breaches = [...snap.breaches];
  sim.vacuumSeen = [...(snap.vacuumSeen ?? [])];
  sim.chunks = snap.chunks.map((c) => ({ ...c }));
  sim.nextChunkAt = snap.nextChunkAt; sim.nextChunkId = snap.nextChunkId;
  sim.airlocks = JSON.parse(JSON.stringify(snap.airlocks));
  sim.airlockOpen = new Set(snap.airlockOpen);
  sim.electroOn = { ...snap.electroOn }; sim.electroWant = { ...snap.electroWant };
  sim.burnAcc = { ...snap.burnAcc };
  sim.issueOn = { ...snap.issueOn }; sim.issueLogAt = { ...snap.issueLogAt };
  sim.warnSeen = [...snap.warnSeen]; sim.seenCond = { ...snap.seenCond };
  sim.starve = { ...snap.starve };
  syncSim(ship, sim);
  return missing;
}

/** A seeded generator resumed at a saved position, or a new seeded one (seed) when none was saved. */
export function resumeRng(snap: SimSnapshot | null, seed: number): Rng {
  return snap?.rng !== null && snap?.rng !== undefined ? seeded(seed, snap.rng) : seeded(seed);
}
