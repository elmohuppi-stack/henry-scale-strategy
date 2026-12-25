// The autosave (M1, Main menu plan §5.1): where the run is kept between visits, when it is written, and how an older
// save is read. Storage is passed in, so the rules can be tested without a browser.
// M1 keeps the autosave in localStorage. The plan moves the saves to IndexedDB with the manual slots (M4),
// because the start-up then has to wait for the database.

import { createDefaultShip } from '../sim/defaultShip';
import { Ship, type ShipData } from '../sim/ship';
import { type SimSnapshot } from '../sim/snapshot';
import { parseSaveFile, type SaveFile, type SaveMeta, wrapBareShip } from './saveFile';

export const AUTOSAVE_KEY = 'raumschiff-dreieck:autosave';
/** The save before this file existed: a bare ship. Kept until the first autosave, then removed. */
export const LEGACY_KEY = 'raumschiff-dreieck:schiff';
/** Real seconds: an autosave at most this often (except when the tab is hidden or the menu opens) */
export const AUTOSAVE_MIN_REAL_S = 20;
/** Real seconds of unpaused play between autosaves */
export const AUTOSAVE_EVERY_REAL_S = 60;

export interface Booted {
  ship: Ship;
  /** The run state to resume, or null: the clock then starts at 0 with fresh stocks */
  snap: SimSnapshot | null;
  shipName: string;
  /** Where the game came from, for messages */
  source: 'autosave' | 'legacy' | 'new';
}

/** Reads the saved game, or the older save, or a new example ship. */
export function bootFrom(storage: Storage): Booted {
  const text = safeGet(storage, AUTOSAVE_KEY);
  if (text !== null) {
    const parsed = parseSaveFile(text);
    if (parsed.ok && parsed.file.ship) {
      try {
        return { ship: Ship.fromJSON(parsed.file.ship), snap: parsed.file.sim, shipName: parsed.file.meta.shipName, source: 'autosave' };
      } catch { /* a damaged save: fall through to the older one */ }
    }
  }
  const legacy = safeGet(storage, LEGACY_KEY);
  if (legacy !== null) {
    try {
      const data = JSON.parse(legacy) as ShipData;
      const wrapped = wrapBareShip(data, 'Example ship');
      if (wrapped.ok) return { ship: Ship.fromJSON(data), snap: null, shipName: 'Example ship', source: 'legacy' };
    } catch { /* unreadable: start a new ship */ }
  }
  return { ship: createDefaultShip(), snap: null, shipName: 'Example ship', source: 'new' };
}

/** The meta of the autosave, for the Continue line (null when there is none or it cannot be read). */
export function readAutosaveMeta(storage: Storage): SaveMeta | null {
  const text = safeGet(storage, AUTOSAVE_KEY);
  if (text === null) return null;
  const parsed = parseSaveFile(text);
  return parsed.ok ? parsed.file.meta : null;
}

/** Writes the autosave. Returns false when storage refused (full or blocked). */
export function writeAutosave(storage: Storage, file: SaveFile): boolean {
  try {
    storage.setItem(AUTOSAVE_KEY, JSON.stringify(file));
  } catch {
    return false;
  }
  // The first successful autosave replaces the older save
  try { storage.removeItem(LEGACY_KEY); } catch { /* nothing to remove */ }
  return true;
}

/**
 * Whether an autosave is due now. `forced` writes always (tab hidden, the menu, a build change); otherwise at most
 * every AUTOSAVE_MIN_REAL_S, and during unpaused play every AUTOSAVE_EVERY_REAL_S or at a new game day.
 */
export function autosaveDue(s: { now: number; lastAt: number; forced: boolean; unpaused: boolean; dayChanged: boolean; changedWhilePaused: boolean }): boolean {
  if (s.forced) return true;
  const since = (s.now - s.lastAt) / 1000;
  if (since < AUTOSAVE_MIN_REAL_S) return false;
  if (s.unpaused) return since >= AUTOSAVE_EVERY_REAL_S || s.dayChanged;
  return s.changedWhilePaused;
}

function safeGet(storage: Storage, key: string): string | null {
  try { return storage.getItem(key); } catch { return null; }
}
