// The in-game menu (M6, Main menu plan §5.6): a card over the paused, dimmed game. Opened from the top bar's Menu
// button or by Esc, when Esc has nothing else to cancel. Entries: Resume, Save game, Load game, Settings, Main menu.

import { tr } from '../ui/i18n';

export interface IngameHandlers {
  onResume(): void;
  onSave(): void;
  onLoad(): void;
  onSettings(): void;
  onMainMenu(): void;
}

/** Shows the card in `root`. The caller hides the layer again through the handlers. */
export function renderIngameMenu(root: HTMLElement, h: IngameHandlers): void {
  root.innerHTML = `<div class="ingame-card panel" role="dialog" aria-label="${tr('Menu')}">
    <h2>${tr('Menu')}</h2>
    <nav class="ingame-list">
      <button data-act="resume" class="ingame-btn on">${tr('Resume')}</button>
      <button data-act="save" class="ingame-btn">${tr('Save game')}</button>
      <button data-act="load" class="ingame-btn">${tr('Load game')}</button>
      <button data-act="settings" class="ingame-btn">${tr('Settings')}</button>
      <button data-act="main" class="ingame-btn">${tr('Main menu')}</button>
    </nav>
  </div>`;
  root.onclick = (e: MouseEvent) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!t) return;
    const act = t.dataset.act;
    if (act === 'resume') h.onResume();
    else if (act === 'save') h.onSave();
    else if (act === 'load') h.onLoad();
    else if (act === 'settings') h.onSettings();
    else if (act === 'main') h.onMainMenu();
  };
  root.querySelector<HTMLButtonElement>('[data-act="resume"]')?.focus();
}
