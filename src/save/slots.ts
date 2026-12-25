// Save slots (M4, Main menu plan §5.1 and §5.4): the autosave plus MANUAL_SLOTS manual slots. The manual slots live in
// IndexedDB (database `scale`, store `saves`); the autosave is in localStorage (see autosave.ts). If IndexedDB is
// blocked, the manual slots are unavailable and the menu says why.

import type { SaveFile, SaveMeta } from './saveFile';
import { parseSaveFile } from './saveFile';
import { AUTOSAVE_KEY } from './autosave';

export const DB_NAME = 'scale';
export const DB_STORE = 'saves';
export const MANUAL_SLOTS = 3;

export type ManualId = 'slot1' | 'slot2' | 'slot3';
export type SlotId = 'autosave' | ManualId;
export const MANUAL_IDS: ManualId[] = ['slot1', 'slot2', 'slot3'];

export interface SlotRecord { meta: SaveMeta; file: SaveFile }
export type SlotList = Record<SlotId, SlotRecord | null>;
/** Why a row cannot be used: a save from a newer game, or a damaged one */
export type SlotProblem = 'newer' | 'damaged' | null;

/** The manual slot store, or null when IndexedDB is not available. */
export interface ManualStore {
  get(id: ManualId): Promise<SlotRecord | null>;
  put(id: ManualId, rec: SlotRecord): Promise<void>;
  remove(id: ManualId): Promise<void>;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('blocked'));
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

function request<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then((db) => new Promise<T>((resolve, reject) => {
    const tx = db.transaction(DB_STORE, mode);
    const req = run(tx.objectStore(DB_STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

/** The manual slots in IndexedDB, or null when the browser refuses it (private mode, blocked). */
export async function openManualStore(): Promise<ManualStore | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    await openDb();
  } catch {
    return null;
  }
  return {
    get: async (id) => (await request<SlotRecord | undefined>('readonly', (s) => s.get(id))) ?? null,
    put: async (id, rec) => { await request('readwrite', (s) => s.put(rec, id)); },
    remove: async (id) => { await request('readwrite', (s) => s.delete(id)); },
  };
}

/** Every row of the slot list, with the autosave first (plan §5.4). Rows that cannot be read are flagged. */
export async function listSlots(storage: Storage, manual: ManualStore | null): Promise<{ rows: { id: SlotId; rec: SlotRecord | null; problem: SlotProblem }[]; manualOk: boolean }> {
  const auto = readAutosaveRecord(storage);
  const rows: { id: SlotId; rec: SlotRecord | null; problem: SlotProblem }[] = [{ id: 'autosave', rec: auto.rec, problem: auto.problem }];
  for (const id of MANUAL_IDS) {
    if (!manual) { rows.push({ id, rec: null, problem: null }); continue; }
    try {
      rows.push({ id, rec: await manual.get(id), problem: null });
    } catch {
      rows.push({ id, rec: null, problem: 'damaged' });
    }
  }
  return { rows, manualOk: manual !== null };
}

/** The autosave as a slot record, with a problem flag when it cannot be used. */
export function readAutosaveRecord(storage: Storage): { rec: SlotRecord | null; problem: SlotProblem } {
  let text: string | null = null;
  try { text = storage.getItem(AUTOSAVE_KEY); } catch { return { rec: null, problem: null }; }
  if (text === null) return { rec: null, problem: null };
  const parsed = parseSaveFile(text);
  if (!parsed.ok) return { rec: null, problem: parsed.reason };
  return { rec: { meta: parsed.file.meta, file: parsed.file }, problem: null };
}

/** The newest filled slot by savedAt (plan §5.4: Continue uses it, not only the autosave). */
export function newestSlot(rows: { id: SlotId; rec: SlotRecord | null }[]): { id: SlotId; rec: SlotRecord } | null {
  let best: { id: SlotId; rec: SlotRecord } | null = null;
  for (const r of rows) {
    if (!r.rec) continue;
    if (!best || r.rec.meta.savedAt > best.rec.meta.savedAt) best = { id: r.id, rec: r.rec };
  }
  return best;
}

/** Writes a game to a manual slot. */
export async function saveToSlot(manual: ManualStore, id: ManualId, file: SaveFile): Promise<void> {
  await manual.put(id, { meta: file.meta, file });
}

