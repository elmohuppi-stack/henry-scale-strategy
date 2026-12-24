// New game dialog (SM6 phase 11, spec §4.1 and §6.1). Shows in the modal layer; the caller starts the game.
import { GOAL_DAYS, type ScenarioMode } from '../sim/scenario';
import type { Difficulty } from '../sim/events';
import { esc } from './format';
import { tr } from './i18n';

export type ShipChoice = 'example' | 'current' | 'empty';
export interface NewGameChoice { ship: ShipChoice; mode: ScenarioMode; difficulty: Difficulty; seed: number }

/** The last dialog choices (not the seed, which is random each time) */
export const LASTGAME_KEY = 'raumschiff-dreieck:newgame';

const DIFF_TEXT: Record<Difficulty, string> = {
  calm: 'Fewer and smaller events. Good for learning.',
  normal: 'The intended challenge.',
  hard: 'Frequent events. Mistakes cost lives.',
};
const SHIP_NAME: Record<ShipChoice, [string, string]> = {
  example: ['Example ship', 'The full kit: plated hull, airlock, suits, vent'],
  current: ['Current ship', 'Your build, with a new crew'],
  empty: ['Empty ship', 'Build from nothing'],
};

/** A random seed for a new game. */
export function randomSeed(): number {
  return 1 + Math.floor(Math.random() * 99999);
}

/** The choices of the last game, with defaults for anything missing or malformed. */
export function lastGame(): NewGameChoice {
  const fallback: NewGameChoice = { ship: 'example', mode: 'survive', difficulty: 'normal', seed: randomSeed() };
  try {
    const x = JSON.parse(localStorage.getItem(LASTGAME_KEY) ?? 'null') as Partial<NewGameChoice> | null;
    if (!x || typeof x !== 'object') return fallback;
    return {
      ship: x.ship === 'current' || x.ship === 'empty' ? x.ship : 'example',
      mode: x.mode === 'build' ? 'build' : 'survive',
      difficulty: x.difficulty === 'calm' || x.difficulty === 'hard' ? x.difficulty : 'normal',
      seed: fallback.seed,
    };
  } catch {
    return fallback;
  }
}

function saveChoice(c: NewGameChoice): void {
  localStorage.setItem(LASTGAME_KEY, JSON.stringify({ ship: c.ship, mode: c.mode, difficulty: c.difficulty }));
}

/**
 * Opens the dialog in `root`. `onStart` gets the choices; `onCancel` runs when the dialog is closed without a start.
 * `hasCurrent`: whether a current ship exists to copy (the "Current ship" choice is disabled otherwise).
 */
export function openNewGame(root: HTMLElement, hasCurrent: boolean, onStart: (c: NewGameChoice) => void, onCancel: () => void): void {
  const last = lastGame();
  const c: NewGameChoice = { ...last, ship: !hasCurrent && last.ship === 'current' ? 'example' : last.ship, seed: randomSeed() };

  const close = (): void => {
    root.hidden = true;
    root.innerHTML = '';
    document.removeEventListener('keydown', onKey, true);
  };
  const start = (): void => {
    if (!Number.isInteger(c.seed) || c.seed < 1) return;
    saveChoice(c);
    close();
    onStart({ ...c });
  };
  const cancel = (): void => { close(); onCancel(); };
  const onKey = (e: KeyboardEvent): void => {
    if (root.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); cancel(); }
    else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); start(); }
  };

  const draw = (): void => {
    const survive = c.mode === 'survive';
    const warn = c.ship === 'empty' && survive
      ? `<div class="warn">${tr('An empty ship has no air or crew quarters: the crew will not survive without building first. The goal timer starts at once.')}</div>`
      : '';
    root.innerHTML = `<div class="modal-card" role="dialog" aria-label="${tr('New game')}" style="width:480px">
      <h2>${tr('New game')}</h2>
      <h3>${tr('Ship')}</h3>
      <div class="cards">${(Object.keys(SHIP_NAME) as ShipChoice[]).map((s) => {
        const [name, desc] = SHIP_NAME[s];
        const off = s === 'current' && !hasCurrent;
        return `<button class="card${c.ship === s ? ' on' : ''}" data-ship="${s}"${off ? ` disabled title="${tr('No current ship')}"` : ''}><b>${esc(tr(name))}</b><small>${esc(tr(desc))}</small></button>`;
      }).join('')}</div>
      <h3>${tr('Goal')}</h3>
      <label class="radio"><input type="radio" name="mode" value="survive"${survive ? ' checked' : ''}> ${tr('Survive {days} days: events happen; keep everyone alive', { days: GOAL_DAYS })}</label>
      <label class="radio"><input type="radio" name="mode" value="build"${survive ? '' : ' checked'}> ${tr('Free build: no goal, no events')}</label>
      <h3>${tr('Difficulty')}</h3>
      <div class="seg">${(Object.keys(DIFF_TEXT) as Difficulty[]).map((d) => `<button data-diff="${d}"${c.difficulty === d ? ' class="on"' : ''}${survive ? '' : ' disabled'}>${tr(d[0].toUpperCase() + d.slice(1))}</button>`).join('')}</div>
      <small class="dim">${survive ? esc(tr(DIFF_TEXT[c.difficulty])) : tr('Difficulty applies to survive runs only.')}</small>
      <h3>${tr('Seed')}</h3>
      <div class="row"><input type="number" id="ng-seed" min="1" step="1" value="${c.seed}" style="width:120px"> <button data-reroll title="${tr('Re-roll the seed')}">🎲</button></div>
      ${warn}
      <div class="modal-foot">
        <button data-cancel>${tr('Cancel')}</button>
        <button class="on" data-start>${tr('Start')}</button>
      </div>
      <small class="dim">${tr('This replaces the current game. It cannot be undone.')}</small>
    </div>`;
  };

  root.onclick = (e: MouseEvent): void => {
    const t = e.target as HTMLElement;
    const ship = t.closest<HTMLElement>('[data-ship]');
    if (ship && !(ship as HTMLButtonElement).disabled) { c.ship = ship.dataset.ship as ShipChoice; draw(); return; }
    const diff = t.closest<HTMLElement>('[data-diff]');
    if (diff) { c.difficulty = diff.dataset.diff as Difficulty; draw(); return; }
    if (t.closest('[data-reroll]')) { c.seed = randomSeed(); draw(); return; }
    if (t.closest('[data-cancel]')) { cancel(); return; }
    if (t.closest('[data-start]')) start();
  };
  root.onchange = (e: Event): void => {
    const t = e.target as HTMLInputElement;
    if (t.name === 'mode') { c.mode = t.value === 'build' ? 'build' : 'survive'; draw(); }
  };
  root.oninput = (e: Event): void => {
    const t = e.target as HTMLInputElement;
    if (t.id === 'ng-seed') c.seed = Math.floor(Number(t.value));
  };

  root.hidden = false;
  document.addEventListener('keydown', onKey, true);
  draw();
  root.querySelector<HTMLButtonElement>('[data-start]')?.focus();
}
