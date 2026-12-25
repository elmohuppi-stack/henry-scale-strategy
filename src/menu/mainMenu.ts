// The main menu screen (M2, Main menu plan §6.1): the title, the button column and the build tag. The sub-screens
// (New Game, Load Game, Settings, Credits) open as modal cards over it, from the handlers the caller passes in.

import { playSound } from '../ui/sound';
import { tr } from '../ui/i18n';
import { APP_VERSION } from '../version';

export interface ContinueLine {
  /** For example "Day 12 · Normal · saved 3 min ago" */
  text: string;
}

export interface MenuHandlers {
  onContinue(): void;
  onNewGame(): void;
  onLoadGame(): void;
  onSettings(): void;
  onCredits(): void;
}

export interface MenuState {
  /** null: no saved game yet (Continue is disabled) */
  continueLine: ContinueLine | null;
}

/** Build tag: "v0.1.0 · SM6 · Indev", with "· dev" in development builds (plan §6.1). */
export function buildTag(dev: boolean): string {
  return `v${APP_VERSION} · SM6 · Indev${dev ? ' · dev' : ''}`;
}

/** How long ago a time was saved, as a short English or German phrase. */
export function savedAgo(savedAt: number, now: number): string {
  const min = Math.floor((now - savedAt) / 60000);
  if (min < 1) return tr('saved just now');
  if (min < 60) return tr('saved {n} min ago', { n: min });
  const h = Math.floor(min / 60);
  if (h < 24) return tr('saved {n} h ago', { n: h });
  return tr('saved {n} days ago', { n: Math.floor(h / 24) });
}

/** Builds the menu into the root element. Returns the buttons so the caller can enable or disable them. */
export function renderMainMenu(root: HTMLElement, state: MenuState, h: MenuHandlers, dev: boolean): void {
  const entries: { id: string; label: string; sub?: string; enabled: boolean; tip?: string; run: () => void }[] = [
    {
      id: 'continue', label: tr('Continue'), sub: state.continueLine?.text,
      enabled: state.continueLine !== null, tip: tr('No saved game yet.'), run: h.onContinue,
    },
    { id: 'new', label: tr('New Game'), enabled: true, run: h.onNewGame },
    { id: 'load', label: tr('Load Game'), enabled: true, run: h.onLoadGame },
    { id: 'settings', label: tr('Settings'), enabled: true, run: h.onSettings },
    { id: 'credits', label: tr('Credits'), enabled: true, run: h.onCredits },
  ];
  root.replaceChildren();
  const stack = document.createElement('div');
  stack.className = 'menu-stack';
  const title = document.createElement('div');
  title.className = 'menu-title';
  title.textContent = 'SCALE';
  stack.append(title);
  const column = document.createElement('nav');
  column.className = 'menu-column';
  column.setAttribute('aria-label', tr('Main menu'));
  for (const e of entries) {
    const b = document.createElement('button');
    b.className = 'menu-btn';
    b.dataset.id = e.id;
    b.disabled = !e.enabled;
    if (!e.enabled && e.tip) b.title = e.tip;
    const label = document.createElement('span');
    label.className = 'menu-label';
    label.textContent = e.label;
    b.append(label);
    if (e.sub) {
      const sub = document.createElement('span');
      sub.className = 'menu-sub';
      sub.textContent = e.sub;
      b.append(sub);
    }
    b.onclick = () => { playSound('click'); e.run(); };
    column.append(b);
  }
  stack.append(column);
  root.append(stack);
  const tag = document.createElement('div');
  tag.className = 'menu-tag';
  tag.textContent = buildTag(dev);
  root.append(tag);
  keyboardFocus(column);
}

/** ↑/↓ move between the enabled buttons; the first enabled button gets the focus on load (plan §6.1). */
function keyboardFocus(column: HTMLElement): void {
  column.onkeydown = (ev) => {
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    const items = [...column.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    if (!items.length) return;
    ev.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = ev.key === 'ArrowDown' ? (at + 1) % items.length : (at <= 0 ? items.length - 1 : at - 1);
    items[next].focus();
  };
  const first = column.querySelector<HTMLButtonElement>('button:not(:disabled)');
  first?.focus();
}
