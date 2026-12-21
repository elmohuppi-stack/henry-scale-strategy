// Text helpers for the panels (SM6 phase 1).
import { DAY_SECONDS } from '../sim/constants';

/** One game hour: a day has 24 of them (2.5 sim seconds each) */
const HOUR_S = DAY_SECONDS / 24;

/** Game day and clock time for a sim time in seconds: "D3 14:20" (short) and "Day 3, 14:20" (full). */
export function formatTime(t: number): { short: string; full: string } {
  const day = Math.floor(t / DAY_SECONDS) + 1;
  const inDay = t % DAY_SECONDS;
  const hour = Math.floor(inDay / HOUR_S);
  const minute = Math.floor(((inDay % HOUR_S) / HOUR_S) * 60);
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return { short: `D${day} ${hh}:${mm}`, full: `Day ${day}, ${hh}:${mm}` };
}

/** Name of a body part for the panels and the log: "lung_l" is "Lung (left)" (SM6 phase 4). */
export function partName(id: string): string {
  const s = id.replace(/_l$/, ' (left)').replace(/_r$/, ' (right)').replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Whole numbers with thin-space thousands: 12 000 */
export function fmtNum(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');
}

/** Escapes text for use in innerHTML. */
export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
