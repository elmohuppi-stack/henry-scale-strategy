// The Credits popup (M5, Main menu plan §5.5): the project's own lines, the sound credits from public/audio/CREDITS.md
// (imported as raw text at build time), and what the game is built with.

import creditsMd from 'virtual:credits-md';
import { BUILT_WITH, MADE_BY } from '../credits';
import { esc } from '../ui/format';
import { tr } from '../ui/i18n';

export interface SoundCredit { files: string; source: string; licence: string }

/** The rows of the table in CREDITS.md: file names, source, licence. The header and divider rows are skipped. */
export function parseSoundCredits(md: string): SoundCredit[] {
  const rows: SoundCredit[] = [];
  for (const line of md.split(/\r?\n/)) {
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 3) continue;
    if (cells[0] === 'File' || /^-+$/.test(cells[0])) continue;
    rows.push({ files: cells[0], source: cells[1], licence: cells[2] });
  }
  return rows;
}

/** Opens the credits card in the modal layer. Esc or Close shuts it. */
export function openCredits(root: HTMLElement): void {
  const close = (): void => {
    root.hidden = true;
    root.innerHTML = '';
    root.onclick = null;
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (!root.hidden && e.key === 'Escape') { e.preventDefault(); close(); }
  };
  const sound = parseSoundCredits(creditsMd)
    .map((r) => `<tr><td>${esc(r.files)}</td><td>${esc(r.source)}</td><td>${esc(r.licence)}</td></tr>`).join('');
  root.innerHTML = `<div class="modal-card" role="dialog" aria-label="${tr('Credits')}" style="width:440px">
    <h2>${tr('Credits')}</h2>
    <h3>${tr('Made by')}</h3>
    ${MADE_BY.map((l) => `<p>${esc(l)}</p>`).join('')}
    <h3>${tr('Sound')}</h3>
    <table class="credits"><tr><th>${tr('File')}</th><th>${tr('Source')}</th><th>${tr('Licence')}</th></tr>${sound}</table>
    <h3>${tr('Built with')}</h3>
    <p>${esc(BUILT_WITH.join(', '))}</p>
    <div class="modal-foot"><span style="flex:1"></span><button data-close>${tr('Close')}</button></div>
  </div>`;
  root.onclick = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('[data-close]')) close();
  };
  root.hidden = false;
  document.addEventListener('keydown', onKey, true);
  root.querySelector<HTMLButtonElement>('[data-close]')?.focus();
}
