// The ship log panel, bottom left (SM6 phase 1, spec §6.2).
import type { LogEntry } from '../sim/log';
import { esc, formatTime } from './format';
import { tr } from './i18n';
import { trSim } from './simText';

export type LogFilter = 'all' | 'danger' | 'warn' | 'crew' | 'events';
export const LOG_FILTERS: { id: LogFilter; name: string }[] = [
  { id: 'all', name: 'All' },
  { id: 'danger', name: 'Danger' },
  { id: 'warn', name: 'Warnings' },
  { id: 'crew', name: 'Crew' },
  { id: 'events', name: 'Events' },
];

/** Rows drawn at most (the newest) */
export const LOG_ROWS_RENDERED = 150;

export function filterLog(entries: LogEntry[], f: LogFilter): LogEntry[] {
  return entries.filter((e) => {
    if (f === 'danger') return e.sev === 'danger';
    if (f === 'warn') return e.sev !== 'info';
    if (f === 'crew') return e.cat === 'crew' || e.cat === 'death';
    if (f === 'events') return e.cat === 'event' || e.cat === 'damage';
    return true;
  });
}

export function renderLog(el: HTMLElement, entries: LogEntry[], f: LogFilter, open: boolean): void {
  const chips = LOG_FILTERS.map((c) => `<button class="chip${c.id === f ? ' on' : ''}" data-filter="${c.id}">${tr(c.name)}</button>`).join('');
  const header = `<div class="lhead"><h3>${tr('Ship log')}</h3><div class="chips">${chips}</div>`
    + `<button class="icon" data-logtoggle title="${tr(open ? 'Collapse the log' : 'Open the log')}">${open ? '▾' : '▴'}</button></div>`;
  if (!open) {
    el.innerHTML = header;
    return;
  }
  const shown = filterLog(entries, f).slice(-LOG_ROWS_RENDERED).reverse();
  const rows = shown.length
    ? shown.map((e) => {
      if (e.cat === 'day') return `<div class="dayrow">${esc(trSim(e.text.replace(' begins.', '')))}</div>`;
      const time = formatTime(e.t);
      const place = e.cell !== undefined || e.anchor !== undefined || e.crew !== undefined;
      return `<div class="row${place ? ' place' : ''}" data-id="${e.id}" title="${esc(time.full)}">`
        + `<span class="time">${esc(time.short)}</span>`
        + `<span class="text"><i class="dot ${e.sev}"></i>${esc(trSim(e.text))}${e.count > 1 ? ` <em>×${e.count}</em>` : ''}</span></div>`;
    }).join('')
    : `<p class="empty">${tr('Nothing has happened yet.')}</p>`;
  el.innerHTML = `${header}<div class="list">${rows}</div>`;
}
