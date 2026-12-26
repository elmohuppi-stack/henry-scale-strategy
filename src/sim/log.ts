// Ship log (SM6 phase 1): what happened, where and why. The simulation writes it; the UI shows it.
import type { Ship } from './ship';
import { cellKey, edgeCells } from './grid';

export type LogCat = 'event' | 'damage' | 'crew' | 'death' | 'job' | 'system' | 'day';
export type LogSev = 'info' | 'warn' | 'danger';

export interface LogEntry {
  id: number;
  /** Sim seconds */
  t: number;
  cat: LogCat;
  sev: LogSev;
  /** Short title for the alert cards, e.g. "Hull breach" */
  title: string;
  /** Full text */
  text: string;
  /** Where it happened (triangle) */
  cell?: string;
  /** Crew id */
  crew?: number;
  /** Machine anchor */
  anchor?: string;
  /** 1, or more when merged */
  count: number;
}

/** Entries kept; the oldest are dropped (SM6 spec p01 §2) */
export const LOG_MAX = 500;
/** The same text at the same place within this many sim seconds is merged into one entry ("×2") */
export const LOG_MERGE_S = 30;
/** A machine's failure is logged again only after this many sim seconds */
export const ISSUE_LOG_COOLDOWN_S = 30;

/** Adds an entry, or merges it into the newest entry with the same text and place (if it is recent enough). */
export function addLog(log: LogEntry[], e: Omit<LogEntry, 'id' | 'count' | 't'>, now: number): LogEntry {
  for (let i = log.length - 1; i >= 0; i--) {
    const old = log[i];
    if (old.text !== e.text || (old.cell ?? '') !== (e.cell ?? '')) continue;
    if (now - old.t <= LOG_MERGE_S) {
      old.count += 1;
      old.t = now;
      return old;
    }
    break;
  }
  const entry: LogEntry = { ...e, id: (log[log.length - 1]?.id ?? 0) + 1, t: now, count: 1 };
  log.push(entry);
  if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX);
  return entry;
}

/** Anything that writes into the log: the simulation state, or a crew roster. */
export interface LogTarget {
  time?: number;
  log?: LogEntry[];
  logRev?: number;
}

/** Writes one entry (if the target has a log). Bumps `logRev` so the UI knows to redraw. */
export function writeLog(target: LogTarget, e: Omit<LogEntry, 'id' | 'count' | 't'>): void {
  if (!target.log) return;
  addLog(target.log, e, target.time ?? 0);
  target.logRev = (target.logRev ?? 0) + 1;
}

/** The room's type for the log texts; an untyped room is "Empty room". */
export function roomName(ship: Ship, cell: string): string {
  const room = ship.roomAt(cell);
  return room && room.type !== 'Empty' ? room.type : 'Empty room';
}

/** The floor triangle inside a hull edge (the side that is on the ship). */
export function insideCell(ship: Ship, edge: string): string {
  const [p, q] = edgeCells(edge);
  return ship.floor.has(cellKey(...p)) ? cellKey(...p) : cellKey(...q);
}

/** What the log needs to know about breaches and cables between two steps. */
export interface ChangeTarget extends LogTarget {
  breaches: string[];
  /** Open-to-space edges as of the last check (absent = none) */
  seenOpen?: string[];
  seenBreaches?: string[];
  seenCut?: string[];
}

/**
 * Logs breaches opened or sealed and cables cut or repaired since the last call. Covers every cause
 * (debug tools, events, crew jobs), so the writers need no hooks of their own.
 */
export function recordChanges(ship: Ship, target: ChangeTarget): void {
  // Nothing is known as seen at the start, so what is already there is logged once
  const seenB = target.seenBreaches ?? [];
  const seenC = target.seenCut ?? [];
  for (const e of target.breaches) {
    if (seenB.includes(e)) continue;
    const cell = insideCell(ship, ship.breachSide(e));
    writeLog(target, {
      cat: 'damage', sev: 'danger', title: 'Hull breach', cell,
      text: `A breach opened in the ${roomName(ship, cell)}. Air is escaping.`,
    });
  }
  for (const e of seenB) {
    if (target.breaches.includes(e)) continue;
    const cell = insideCell(ship, ship.breachSide(e));
    writeLog(target, {
      cat: 'job', sev: 'info', title: 'Breach sealed', cell,
      text: `The breach in the ${roomName(ship, cell)} was sealed.`,
    });
  }
  for (const k of ship.brokenCables) {
    if (seenC.includes(k)) continue;
    writeLog(target, {
      cat: 'damage', sev: 'warn', title: 'Cable cut', cell: k,
      text: `A cable was cut in the ${roomName(ship, k)}. Machines behind it may lose power.`,
    });
  }
  for (const k of seenC) {
    if (ship.brokenCables.has(k) || !ship.cables.has(k)) continue;
    writeLog(target, {
      cat: 'job', sev: 'info', title: 'Cable repaired', cell: k,
      text: `A cable was repaired in the ${roomName(ship, k)}.`,
    });
  }
  // Hull plating: an edge that becomes open opens its room; an open edge that gets plated is logged
  const seenO = target.seenOpen ?? [];
  const nowO = ship.openEdges();
  const nowSet = new Set(nowO);
  for (const e of nowO) {
    if (seenO.includes(e)) continue;
    const cell = insideCell(ship, ship.breachSide(e));
    writeLog(target, { cat: 'system', sev: 'warn', title: 'Room opened', cell, text: `The ${roomName(ship, cell)} is open to space.` });
  }
  for (const e of seenO) {
    if (nowSet.has(e) || !ship.hull.has(e)) continue;
    const cell = insideCell(ship, ship.breachSide(e));
    writeLog(target, { cat: 'job', sev: 'info', title: 'Hull plated', cell, text: `The hull of the ${roomName(ship, cell)} was plated.` });
  }
  target.seenOpen = nowO;
  target.seenBreaches = [...target.breaches];
  target.seenCut = [...ship.brokenCables];
}

/** Rooms entering and leaving vacuum (SM6 phase 2). `vacuum` holds the rooms in vacuum now (anchors). */
export function recordVacuum(ship: Ship, target: LogTarget & { vacuum: string[]; vacuumSeen?: string[] }): void {
  const was = new Set(target.vacuumSeen ?? []);
  const now = new Set(target.vacuum);
  for (const a of target.vacuum) {
    if (!was.has(a)) writeLog(target, { cat: 'damage', sev: 'danger', title: 'Vacuum', cell: a, text: `The ${roomName(ship, a)} is in vacuum.` });
  }
  for (const a of was) {
    if (!now.has(a)) writeLog(target, { cat: 'system', sev: 'info', title: 'Pressure restored', cell: a, text: `The ${roomName(ship, a)} holds air again.` });
  }
  target.vacuumSeen = [...target.vacuum];
}
