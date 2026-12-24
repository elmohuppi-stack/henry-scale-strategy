// Alert cards for danger entries, bottom right (SM6 phase 1, spec §6.3).
import type { LogEntry } from '../sim/log';
import { esc, formatTime } from './format';
import { tr } from './i18n';

/** Cards shown at most; the rest are counted */
export const ALERT_MAX_VISIBLE = 4;

export function renderAlerts(el: HTMLElement, cards: LogEntry[], autopause: boolean): void {
  const visible = cards.slice(-ALERT_MAX_VISIBLE);
  const more = cards.length - visible.length;
  const list = visible.map((e) => {
    const place = e.cell !== undefined || e.anchor !== undefined || e.crew !== undefined;
    return `<div class="card danger" data-id="${e.id}">`
      + `<div class="ctop"><b>${esc(e.title)}</b><span class="when">${esc(formatTime(e.t).short)}</span></div>`
      + `<div class="ctext" title="${esc(e.text)}">${esc(e.text)}</div>`
      + `<div class="cbtn">${place ? '<button data-jump="' + e.id + '">' + tr('Jump') + '</button>' : ''}<button class="icon" data-close="${e.id}" title="${tr('Close')}">✕</button></div>`
      + '</div>';
  }).join('');
  const moreRow = more > 0 ? `<button class="link" data-more>${tr('+{n} more', { n: more })}</button>` : '';
  const footer = `<label class="ap"><input type="checkbox" data-autopause${autopause ? ' checked' : ''}> ${tr('Pause on danger')}</label>${moreRow}`;
  el.innerHTML = `${list}<div class="afoot">${footer}</div>`;
  el.hidden = cards.length === 0 && !autopause;
}
