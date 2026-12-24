// First-time hints (SM6 phase 12, spec §4.2): a short card the first time a mechanic matters. Seen hints are kept per browser.
import { esc } from './format';
import { tr } from './i18n';

export type HintId = 'start' | 'breach' | 'vacuum' | 'fire' | 'broken' | 'power' | 'dieoff' | 'suit';

/** The hints in table order (spec §4.2): when several trigger at once, this order decides. */
export const HINT_ORDER: HintId[] = ['start', 'breach', 'vacuum', 'fire', 'broken', 'power', 'dieoff', 'suit'];

export const HINTS: Record<HintId, { title: string; text: string }> = {
  start: { title: 'Keep them alive', text: 'Survive 30 days. Watch the resource bar at the top. Red means trouble within 2 days. The ship log (bottom left) tells you what happened.' },
  breach: { title: 'Hull breach', text: 'The room loses its air. The System Terminal stops the vents from refilling it. A crew member in an EVA suit will seal it.' },
  vacuum: { title: 'Vacuum', text: 'Crew without suits can\'t enter. Anyone caught inside must get out within seconds.' },
  fire: { title: 'Fire', text: 'Crew fight it on their own. You can also seal the room\'s doors to starve it, or vent the room with an emergency vent.' },
  broken: { title: 'Broken machine', text: 'A crew member repairs it. Check the Jobs tab priorities if nobody does.' },
  power: { title: 'Not enough power', text: 'Machines with the highest priority number switch off first. Switch off what you don\'t need.' },
  dieoff: { title: 'Algae died', text: 'Reseeding needs biomass. The electrolyser can keep the O₂ tanks up meanwhile.' },
  suit: { title: 'No free suit', text: 'Build another suit locker, or wait until a suit comes back.' },
};

/** Where the seen hints are kept (the browser only, not the ship) */
export const HINTS_KEY = 'raumschiff-dreieck:hints';
/** Real seconds between a trigger and the card (spec §2) */
export const HINT_DELAY_S = 1;

export function seenHints(): Set<string> {
  try {
    const x = JSON.parse(localStorage.getItem(HINTS_KEY) ?? '[]');
    return new Set(Array.isArray(x) ? x.map(String) : []);
  } catch {
    return new Set();
  }
}

function markSeen(id: string): void {
  const s = seenHints();
  s.add(id);
  localStorage.setItem(HINTS_KEY, JSON.stringify([...s]));
}

/**
 * The hint card. A trigger queues its hint; the card shows after HINT_DELAY_S real seconds, one at a time, and
 * never pauses the game. "OK" marks it seen; "Don't show hints" marks them all seen.
 */
export class Hints {
  private queue: HintId[] = [];
  private shown: HintId | null = null;
  private due = 0;

  constructor(private el: HTMLElement) {
    el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-hint-ok]')) this.ok();
      else if (t.closest('[data-hint-off]')) this.dismissAll();
    });
  }

  /** Queues the hints that triggered this frame (the seen ones are skipped). */
  trigger(ids: HintId[], now: number): void {
    const seen = seenHints();
    for (const id of HINT_ORDER) {
      if (!ids.includes(id) || seen.has(id) || this.queue.includes(id) || this.shown === id) continue;
      this.queue.push(id);
      if (!this.shown && !this.due) this.due = now + HINT_DELAY_S * 1000;
    }
  }

  /** Shows the next hint when its delay has passed. Call once per frame. */
  tick(now: number): void {
    if (this.shown || !this.queue.length || !this.due || now < this.due) return;
    this.shown = this.queue.shift()!;
    this.due = 0;
    const h = HINTS[this.shown];
    this.el.innerHTML = `<div class="hint-card"><b>${esc(tr(h.title))}</b><p>${esc(tr(h.text))}</p>
      <div class="hint-foot"><button data-hint-off>${tr("Don't show hints")}</button><button class="on" data-hint-ok>${tr('OK')}</button></div></div>`;
    this.el.hidden = false;
  }

  private ok(): void {
    if (this.shown) markSeen(this.shown);
    this.shown = null;
    this.el.hidden = true;
    this.el.innerHTML = '';
    this.due = this.queue.length ? performance.now() + HINT_DELAY_S * 1000 : 0;
  }

  private dismissAll(): void {
    for (const id of HINT_ORDER) markSeen(id);
    this.queue = [];
    this.shown = null;
    this.due = 0;
    this.el.hidden = true;
    this.el.innerHTML = '';
  }
}
