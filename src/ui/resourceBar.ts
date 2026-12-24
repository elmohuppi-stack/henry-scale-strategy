// The resource bar under the top bar (SM6 phase 1, spec §4.5 and §6.1).
import { esc } from './format';
import { tr } from './i18n';

export type Trend = 'up' | 'down' | 'flat';

export interface ResItem {
  key: string;
  label: string;
  /** Main value */
  value: string;
  /** Small text after the value */
  small: string;
  /** Swatch colour; none for the crew item */
  color?: string;
  /** Arrow; none when there is no trend */
  trend?: Trend;
  /** Text turns red */
  red: boolean;
  /** Tooltip with the full explanation */
  title: string;
  /** Click: the view to switch to, or 'crew' */
  click?: string;
}

const ARROW: Record<Trend, string> = { up: '↑', down: '↓', flat: '→' };

/** `progress` (0 to 1) draws a goal bar under the day (survive runs, SM6 phase 11). */
export function renderResourceBar(el: HTMLElement, day: string, items: ResItem[], progress?: number): void {
  const bar = progress === undefined ? '' : `<i class="goalbar"><i style="width:${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%"></i></i>`;
  const parts = [
    `<span class="res day" title="${tr('Game day and clock time')}">${esc(day)}${bar}</span>`,
    ...items.map((it) => `<span class="res${it.red ? ' red' : ''}${it.click ? ' click' : ''}" data-key="${it.key}"${it.click ? ` data-click="${it.click}"` : ''} title="${esc(it.title)}">`
      + (it.color ? `<i class="sw" style="background:${it.color}"></i>` : '')
      + `<span class="lbl">${esc(it.label)}</span> <b>${esc(it.value)}</b>`
      + (it.small ? ` <small>${esc(it.small)}</small>` : '')
      + (it.trend ? ` <em class="tr ${it.trend}${it.red && it.trend === 'down' ? ' warnt' : ''}">${ARROW[it.trend]}</em>` : '')
      + '</span>'),
  ];
  el.innerHTML = parts.join('');
}
