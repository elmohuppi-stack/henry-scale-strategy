// Run summary (SM6 phase 11, spec §6.3): shown on a win or a loss. Built from the scenario and the ship log.
import type { LogEntry } from '../sim/log';
import type { ScenarioState } from '../sim/scenario';
import { esc } from './format';
import { tr } from './i18n';
import { trSim } from './simText';

/** Entries in "Key moments" (spec p11 §2) */
export const SUMMARY_TOP_LOG = 10;

export interface SummaryInput {
  scenario: ScenarioState;
  crewAlive: number;
  crewTotal: number;
  /** Director events by kind over the run */
  events: number;
  log: LogEntry[];
  /** Formats a sim time for the key moments */
  time: (t: number) => string;
}

/** The key moments: all deaths, then the danger entries, then the event warnings; the top ones, by time. */
export function keyMoments(log: LogEntry[], n = SUMMARY_TOP_LOG): LogEntry[] {
  const deaths = log.filter((e) => e.cat === 'death');
  const danger = log.filter((e) => e.sev === 'danger' && e.cat !== 'death');
  const events = log.filter((e) => e.sev === 'warn' && e.cat === 'event');
  const picked = [...deaths, ...danger, ...events].slice(0, n);
  return picked.sort((a, b) => a.t - b.t);
}

const fmt = (v: number, unit = ''): string => (Number.isFinite(v) ? `${Math.round(v)}${unit}` : '–');

/** The modal's inner HTML for a finished run. */
export function summaryHtml(d: SummaryInput): string {
  const r = d.scenario.result;
  if (!r) return '';
  const won = r.kind === 'won';
  const s = d.scenario.stats;
  const title = tr(won ? 'The ship held.' : 'The ship is silent.');
  const colour = won ? 'var(--ok)' : 'var(--danger)';
  const diff = tr(d.scenario.difficulty[0].toUpperCase() + d.scenario.difficulty.slice(1));
  const cell = (label: string, value: string): string => `<div><small class="dim">${esc(tr(label))}</small><div class="stat">${esc(value)}</div></div>`;
  const lost = s.deaths.length
    ? `<h3>${tr('Lost crew')}</h3><ul class="plain">${s.deaths.map((x) => `<li>${esc(x.name)} · day ${x.day} · ${esc(trSim(x.cause))}</li>`).join('')}</ul>`
    : '';
  const moments = keyMoments(d.log);
  const moment = moments.length
    ? `<h3>${tr('Key moments')}</h3><ul class="plain">${moments.map((e) => `<li><small class="dim">${esc(d.time(e.t))}</small> ${esc(trSim(e.text))}</li>`).join('')}</ul>`
    : '';
  const buttons = won
    ? `<button class="on" data-keep>${tr('Keep playing')}</button><button data-newgame>${tr('New game')}</button>`
    : `<button data-look>${tr('Look around')}</button><button class="on" data-newgame>${tr('New game')}</button>`;
  return `<div class="modal-card" role="dialog" aria-label="Run summary" style="width:560px">
    <h2 style="color:${colour}">${title}</h2>
    <small class="dim">${esc(diff)} · ${tr('seed')} ${d.scenario.seed} · ${r.day - 1} ${tr('days')}</small>
    <div class="grid3">
      ${cell('Crew survived', `${d.crewAlive} / ${d.crewTotal}`)}
      ${cell('Events', String(d.events))}
      ${cell('Breaches sealed', String(s.breachesSealed))}
      ${cell('Fires put out', String(s.firesOut))}
      ${cell('Lowest O₂ stock', fmt(s.minO2Stored))}
      ${cell('Lowest water', fmt(s.minWater, ' L'))}
    </div>
    ${lost}
    ${moment}
    <div class="modal-foot">${buttons}</div>
  </div>`;
}
