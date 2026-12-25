// The save file (M1, Main menu plan §5.1): the ship (as before), the run's state, and a small meta block for the
// slot list. A save file is what Export writes for a game; the old localStorage save was a bare ship.

import { DAY_SECONDS } from '../sim/constants';
import { SHIP_FORMAT, SHIP_VERSION, type Ship, type ShipData } from '../sim/ship';
import type { SimState } from '../sim/world';
import { snapshotSim, type SimSnapshot } from '../sim/snapshot';
import type { Difficulty } from '../sim/events';

export const SAVE_FORMAT = 'scale-save';
export const SAVE_VERSION = 1;

export interface SaveMeta {
  savedAt: number;
  day: number;
  hour: number;
  minute: number;
  mode: 'survive' | 'build';
  difficulty: Difficulty | null;
  seed: number | null;
  crewAlive: number;
  crewTotal: number;
  result: null | 'won' | 'lost';
  /** 'Example ship' / 'Empty ship' / 'Imported ship' */
  shipName: string;
  appVersion: string;
}

export interface SaveFile {
  format: typeof SAVE_FORMAT;
  version: number;
  meta: SaveMeta;
  ship: ShipData;
  /** null for a save made before the run state was saved (the clock restarts at 0) */
  sim: SimSnapshot | null;
}

export type ParsedSave =
  | { ok: true; file: SaveFile }
  | { ok: false; reason: 'newer' | 'damaged' };

/** The meta block of a game as it is now. */
export function makeMeta(ship: Ship, sim: SimState, shipName: string, appVersion: string, now = Date.now()): SaveMeta {
  const scenario = ship.crewState?.scenario ?? null;
  const dayIndex = Math.floor(sim.time / DAY_SECONDS);
  const secondsInDay = sim.time - dayIndex * DAY_SECONDS;
  const hourS = DAY_SECONDS / 24;
  const hour = Math.floor(secondsInDay / hourS);
  return {
    savedAt: now,
    day: dayIndex + 1,
    hour,
    minute: Math.floor(((secondsInDay - hour * hourS) / hourS) * 60),
    mode: scenario ? scenario.mode : 'build',
    difficulty: scenario ? scenario.difficulty : null,
    seed: scenario ? scenario.seed : null,
    crewAlive: sim.crew.filter((c) => c.state !== 'dead').length,
    crewTotal: sim.crew.length,
    result: scenario?.result ? scenario.result.kind : null,
    shipName,
    appVersion,
  };
}

/** A save file for a game as it is now. */
export function makeSaveFile(ship: Ship, sim: SimState, shipName: string, appVersion: string, now = Date.now()): SaveFile {
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    meta: makeMeta(ship, sim, shipName, appVersion, now),
    ship: ship.toJSON(),
    sim: snapshotSim(sim),
  };
}

/** Reads a save file's text. A bare ship file (an Export of the ship) is accepted too: it has no run state. */
export function parseSaveFile(text: string): ParsedSave {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return { ok: false, reason: 'damaged' }; }
  const d = data as Partial<SaveFile> | null;
  if (!d || typeof d !== 'object') return { ok: false, reason: 'damaged' };
  if (d.format === SAVE_FORMAT) {
    if (typeof d.version !== 'number' || d.version > SAVE_VERSION) return { ok: false, reason: 'newer' };
    if (!d.meta || !d.ship) return { ok: false, reason: 'damaged' };
    if ((d.ship as { version: number }).version > SHIP_VERSION) return { ok: false, reason: 'newer' };
    return { ok: true, file: d as SaveFile };
  }
  // A bare ship (the Export of earlier versions, or the old localStorage save)
  return wrapBareShip(d as unknown as ShipData, 'Imported ship');
}

/** The old save (a bare ship in localStorage): wrapped with no run state. The clock restarts at 0 when loaded. */
export function wrapBareShip(ship: ShipData, shipName: string): ParsedSave {
  if (!ship || ship.format !== SHIP_FORMAT) return { ok: false, reason: 'damaged' };
  if ((ship.version as number) > SHIP_VERSION) return { ok: false, reason: 'newer' };
  const crew = ship.crew?.length ?? 0;
  const file: SaveFile = {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    meta: {
      savedAt: 0, day: 1, hour: 0, minute: 0, mode: 'build', difficulty: null, seed: null,
      crewAlive: crew, crewTotal: crew, result: null, shipName, appVersion: 'before the save file',
    },
    ship,
    sim: null,
  };
  return { ok: true, file };
}
