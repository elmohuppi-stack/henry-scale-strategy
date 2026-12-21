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
    const cell = insideCell(ship, e);
    writeLog(target, {
      cat: 'damage', sev: 'danger', title: 'Hull breach', cell,
      text: `A breach opened in the ${roomName(ship, cell)}. Air is escaping.`,
    });
  }
  for (const e of seenB) {
    if (target.breaches.includes(e)) continue;
    const cell = insideCell(ship, e);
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
  target.seenBreaches = [...target.breaches];
  target.seenCut = [...ship.brokenCables];
}
