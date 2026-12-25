// New game dialog (SM6 phase 11, spec §4.1 and §6.1; Main menu plan §5.3). Shows in the modal layer; the caller starts the game.
import { GOAL_DAYS, type ScenarioMode } from '../sim/scenario';
import type { Difficulty } from '../sim/events';
import { seedFromText } from '../sim/seed';
import { parseSaveFile } from '../save/saveFile';
import type { ShipData } from '../sim/ship';
import { esc } from './format';
import { tr } from './i18n';

/** Example and empty ships, and "Your own ship" (the last game's ship, or a file) */
export type ShipChoice = 'example' | 'empty' | 'own';
export type OwnSource = 'last' | 'file';
export interface NewGameChoice {
  ship: ShipChoice;
  /** For "Your own ship": where the ship comes from */
  ownSource: OwnSource;
  /** For "Your own ship" from a file: the ship part of the file, and its name */
  fileShip?: ShipData;
  fileName?: string;
  mode: ScenarioMode;
  difficulty: Difficulty;
  seed: number;
}

/** The last dialog choices (not the seed, which is random each time) */
export const LASTGAME_KEY = 'raumschiff-dreieck:newgame';

const DIFF_TEXT: Record<Difficulty, string> = {
  calm: 'Fewer and smaller events. Good for learning.',
  normal: 'The intended challenge.',
  hard: 'Frequent events. Mistakes cost lives.',
};
const SHIP_NAME: Record<ShipChoice, [string, string]> = {
  example: ['Example ship', 'The full kit: plated hull, airlock, suits, vent'],
  own: ['Your own ship', 'Your build, or a ship from a file, with a new crew'],
  empty: ['Empty ship', 'Build from nothing'],
};

/** A random seed for a new game. */
export function randomSeed(): number {
  return 1 + Math.floor(Math.random() * 99999);
}

/** The choices of the last game, with defaults for anything missing or malformed. */
export function lastGame(): NewGameChoice {
  const fallback: NewGameChoice = { ship: 'example', ownSource: 'last', mode: 'survive', difficulty: 'normal', seed: randomSeed() };
  try {
    const x = JSON.parse(localStorage.getItem(LASTGAME_KEY) ?? 'null') as { ship?: string; mode?: string; difficulty?: string } | null;
    if (!x || typeof x !== 'object') return fallback;
    return {
      ship: x.ship === 'empty' ? 'empty' : x.ship === 'own' || x.ship === 'current' ? 'own' : 'example',
      ownSource: 'last',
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
 * `hasLast`: whether there is a last game's ship to take (the "From the last game" source is disabled otherwise).
 */
export function openNewGame(root: HTMLElement, hasLast: boolean, onStart: (c: NewGameChoice) => void, onCancel: () => void): void {
  const last = lastGame();
  const c: NewGameChoice = { ...last, ship: !hasLast && last.ship === 'own' ? 'example' : last.ship, seed: randomSeed() };
  /** The seed text as typed; empty means a random seed */
  let seedText = '';
  let fileError = '';

  const close = (): void => {
    root.hidden = true;
    root.innerHTML = '';
    document.removeEventListener('keydown', onKey, true);
  };
  /** The seed the game uses: the typed text, or the rolled random number */
  const resolvedSeed = (): number => seedFromText(seedText) ?? c.seed;
  const canStart = (): boolean => !(c.ship === 'own' && c.ownSource === 'file' && !c.fileShip);
  const start = (): void => {
    if (!canStart()) return;
    c.seed = resolvedSeed();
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

  /** Picks a ship file: a ship JSON (today's Export) or a save file, whose ship part is used (plan §5.3) */
  const pickFile = (): void => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      const parsed = parseSaveFile(await f.text());
      if (parsed.ok) {
        c.fileShip = parsed.file.ship;
        c.fileName = f.name;
        fileError = '';
      } else {
        c.fileShip = undefined;
        c.fileName = undefined;
        fileError = parsed.reason === 'newer' ? tr('Made with a newer version') : tr('Not a ship or save file');
      }
      draw();
    };
    input.click();
  };

  const draw = (): void => {
    const survive = c.mode === 'survive';
    const own = c.ship === 'own';
    const warn = c.ship === 'empty' && survive
      ? `<div class="warn">${tr('An empty ship has no air or crew quarters: the crew will not survive without building first. The goal timer starts at once.')}</div>`
      : '';
    const ownBlock = own ? `<div class="own-src">
        <button data-own="last" class="${c.ownSource === 'last' ? 'on' : ''}"${hasLast ? '' : ' disabled title="' + esc(tr('No saved game yet.')) + '"'}>${tr('From the last game')}</button>
        <button data-own="file" class="${c.ownSource === 'file' ? 'on' : ''}">${tr('From a file…')}</button>
        ${c.ownSource === 'file' ? `<div class="own-file">${c.fileName
          ? `<span>${esc(c.fileName)}</span> <button data-pick>${tr('Choose another file…')}</button>`
          : `<button data-pick>${tr('Choose file…')}</button>`}${fileError ? ` <span class="warn">${esc(fileError)}</span>` : ''}</div>` : ''}
      </div>` : '';
    root.innerHTML = `<div class="modal-card" role="dialog" aria-label="${tr('New game')}" style="width:480px">
      <h2>${tr('New game')}</h2>
      <h3>${tr('Ship')}</h3>
      <div class="cards">${(Object.keys(SHIP_NAME) as ShipChoice[]).map((s) => {
        const [name, desc] = SHIP_NAME[s];
        return `<button class="card${c.ship === s ? ' on' : ''}" data-ship="${s}"><b>${esc(tr(name))}</b><small>${esc(tr(desc))}</small></button>`;
      }).join('')}</div>
      ${ownBlock}
      <h3>${tr('Goal')}</h3>
      <label class="radio"><input type="radio" name="mode" value="survive"${survive ? ' checked' : ''}> ${tr('Survive {days} days: events happen; keep everyone alive', { days: GOAL_DAYS })}</label>
      <label class="radio"><input type="radio" name="mode" value="build"${survive ? '' : ' checked'}> ${tr('Free build: no goal, no events')}</label>
      <h3>${tr('Difficulty')}</h3>
      <div class="seg">${(Object.keys(DIFF_TEXT) as Difficulty[]).map((d) => `<button data-diff="${d}"${c.difficulty === d ? ' class="on"' : ''}${survive ? '' : ' disabled'}>${tr(d[0].toUpperCase() + d.slice(1))}</button>`).join('')}</div>
      <small class="dim">${survive ? esc(tr(DIFF_TEXT[c.difficulty])) : tr('Difficulty applies to survive runs only.')}</small>
      <h3>${tr('Seed')}</h3>
      <div class="row">
        <input type="text" id="ng-seed" placeholder="${tr('random')}" value="${esc(seedText)}" style="width:160px" autocomplete="off">
        <small class="dim" id="ng-seed-out">→ ${resolvedSeed()}</small>
        <button data-reroll title="${tr('Random seed')}">🎲</button>
      </div>
      ${warn}
      <div class="modal-foot">
        <button data-cancel>${tr('Cancel')}</button>
        <button class="on" data-start${canStart() ? '' : ' disabled'}>${tr('Start')}</button>
      </div>
      <small class="dim">${tr('Starts a new game. Your last game stays in the autosave until you play this one for a minute.')}</small>
    </div>`;
    const seedInput = root.querySelector<HTMLInputElement>('#ng-seed');
    if (seedInput) seedInput.focus();
  };

  root.onclick = (e: MouseEvent): void => {
    const t = e.target as HTMLElement;
    const ship = t.closest<HTMLElement>('[data-ship]');
    if (ship) { c.ship = ship.dataset.ship as ShipChoice; draw(); return; }
    const own = t.closest<HTMLElement>('[data-own]');
    if (own && !(own as HTMLButtonElement).disabled) { c.ownSource = own.dataset.own as OwnSource; draw(); return; }
    if (t.closest('[data-pick]')) { pickFile(); return; }
    const diff = t.closest<HTMLElement>('[data-diff]');
    if (diff) { c.difficulty = diff.dataset.diff as Difficulty; draw(); return; }
    if (t.closest('[data-reroll]')) { c.seed = randomSeed(); seedText = String(c.seed); draw(); return; }
    if (t.closest('[data-cancel]')) { cancel(); return; }
    if (t.closest('[data-start]')) start();
  };
  root.onchange = (e: Event): void => {
    const t = e.target as HTMLInputElement;
    if (t.name === 'mode') { c.mode = t.value === 'build' ? 'build' : 'survive'; draw(); }
  };
  root.oninput = (e: Event): void => {
    const t = e.target as HTMLInputElement;
    if (t.id !== 'ng-seed') return;
    seedText = t.value;
    // The resolved number updates as the text is typed; the field keeps its focus
    const out = root.querySelector('#ng-seed-out');
    if (out) out.textContent = `→ ${resolvedSeed()}`;
  };

  root.hidden = false;
  document.addEventListener('keydown', onKey, true);
  draw();
}
