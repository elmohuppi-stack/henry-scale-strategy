// The save slot screen (M4, Main menu plan §5.4): Load Game from the main menu, and Save game from the in-game menu.
// Rows: the autosave, then the manual slots. Buttons: Load, Save here, Export…, Delete (×), and Import save file….

import { esc } from '../ui/format';
import { tr } from '../ui/i18n';
import { parseSaveFile, type SaveFile, type SaveMeta } from '../save/saveFile';
import { listSlots, MANUAL_IDS, type ManualId, type ManualStore, type SlotId, type SlotRecord, saveToSlot } from '../save/slots';
import { savedAgo } from './mainMenu';

export interface SlotScreenContext {
  root: HTMLElement;
  storage: Storage;
  manual: ManualStore | null;
  mode: 'load' | 'save';
  /** Load: starts the game from a record (the screen closes first) */
  onLoad(rec: SlotRecord): void;
  /** Save: the file for the game as it is now */
  makeFile(): SaveFile;
  /** Called after the slots change, so the caller can refresh the Continue line */
  onChanged(): void;
  /** Called when the screen closes */
  onClose(): void;
}

/** "Example ship · Normal" (the difficulty, or Free build) */
function shipLine(m: SaveMeta): string {
  const mode = m.mode === 'survive' && m.difficulty ? tr(m.difficulty[0].toUpperCase() + m.difficulty.slice(1)) : tr('Free build');
  return `${tr(m.shipName)} · ${mode}`;
}

/** "Day 12, 06:00 · 7 of 9 crew · saved 3 min ago" plus the run's end (plan §5.4) */
function detailLine(m: SaveMeta, now: number): string {
  const end = m.result === 'won' ? ` · ${tr('won')}` : m.result === 'lost' ? ` · ${tr('lost')}` : '';
  const hh = `${String(m.hour).padStart(2, '0')}:${String(m.minute ?? 0).padStart(2, '0')}`;
  return `${tr('Day {n}, {hh}', { n: m.day, hh })} · ${tr('{a} of {b} crew', { a: m.crewAlive, b: m.crewTotal })} · ${savedAgo(m.savedAt, now)}${end}`;
}

/** Downloads a save file as scale-<slot>-day<N>.json (plan §5.4). */
function download(id: SlotId, file: SaveFile): void {
  const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `scale-${id}-day${file.meta.day}.json`;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 0);
}

/** Opens the slot screen in ctx.root. */
export async function openSlotScreen(ctx: SlotScreenContext): Promise<void> {
  const { root } = ctx;
  let deleting: ManualId | null = null;
  let deleteTimer = 0;
  /** A save file being imported while every manual slot is full: the next Replace button takes it */
  let importing: SaveFile | null = null;
  let notice = '';

  const close = (): void => {
    clearTimeout(deleteTimer);
    root.hidden = true;
    root.innerHTML = '';
    root.onclick = null;
    document.removeEventListener('keydown', onKey, true);
    ctx.onClose();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (root.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  };

  const row = (id: SlotId, label: string, body: string, buttons: string, isAuto: boolean): string =>
    `<div class="slot-row${isAuto ? ' auto' : ''}${deleting === id ? ' deleting' : ''}" data-row="${id}">` +
    `<div class="slot-body"><b>${esc(label)}</b>${body}</div><div class="slot-btns">${buttons}</div></div>`;

  const draw = async (): Promise<void> => {
    const { rows, manualOk } = await listSlots(ctx.storage, ctx.manual);
    const now = Date.now();
    const rowsHtml = rows.map((r) => {
      const isAuto = r.id === 'autosave';
      const label = isAuto ? tr('Autosave') : tr('Slot {n}', { n: MANUAL_IDS.indexOf(r.id as ManualId) + 1 });
      const canSave = ctx.mode === 'save' && !isAuto && manualOk;
      const canReplace = importing !== null && !isAuto && manualOk;
      if (r.problem) {
        const text = r.problem === 'newer' ? tr('Made with a newer version') : tr('Damaged save');
        const btn = !isAuto && manualOk ? `<button data-delete="${r.id}" class="icon" title="${tr('Delete')}">×</button>` : '';
        return row(r.id, label, `<div class="warn">${esc(text)}</div>`, btn, isAuto);
      }
      if (!r.rec) {
        const btn = canSave ? `<button data-save="${r.id}">${tr('Save here')}</button>` : canReplace ? `<button data-replace="${r.id}">${tr('Replace')}</button>` : '';
        return row(r.id, label, `<div class="dim">${tr('Empty slot')}</div>`, btn, isAuto);
      }
      const m = r.rec.meta;
      const body = `<div class="slot-ship">${esc(shipLine(m))}</div><div class="slot-detail dim">${esc(detailLine(m, now))}</div>` +
        (deleting === r.id ? `<div class="warn">${tr('Delete? This cannot be undone.')} <button data-confirm="${r.id}">${tr('Delete')}</button></div>` : '');
      const buttons = [
        ctx.mode === 'load' ? `<button class="on" data-load="${r.id}">${tr('Load')}</button>` : '',
        canSave ? `<button data-save="${r.id}">${tr('Save here')}</button>` : '',
        canReplace ? `<button data-replace="${r.id}">${tr('Replace')}</button>` : '',
        !isAuto ? `<button data-export="${r.id}">${tr('Export…')}</button>` : '',
        !isAuto && manualOk ? `<button data-delete="${r.id}" class="icon" title="${tr('Delete')}">×</button>` : '',
      ].join(' ');
      return row(r.id, label, body, buttons, isAuto);
    }).join('');
    root.innerHTML = `<div class="modal-card slots" role="dialog" aria-label="${ctx.mode === 'load' ? tr('Load game') : tr('Save game')}" style="width:520px">
      <h2>${ctx.mode === 'load' ? tr('Load game') : tr('Save game')}</h2>
      ${manualOk ? '' : `<div class="warn">${tr('Save slots need browser storage.')}</div>`}
      ${importing ? `<div class="dim">${tr('All slots are full: choose a slot to replace.')}</div>` : ''}
      <div class="slot-list">${rowsHtml}</div>
      <div class="modal-foot">
        ${manualOk ? `<button data-import="1">${tr('Import save file…')}</button>` : ''}
        ${notice ? `<span class="dim">${esc(notice)}</span>` : ''}
        <span style="flex:1"></span>
        <button data-close>${tr('Close')}</button>
      </div>
    </div>`;
  };

  /** Loads a row: the record comes from the store as it is now */
  const loadRow = async (id: SlotId): Promise<void> => {
    const { rows } = await listSlots(ctx.storage, ctx.manual);
    const r = rows.find((x) => x.id === id);
    if (r?.rec) { close(); ctx.onLoad(r.rec); }
  };

  /** Writes a file into a manual slot, and redraws */
  const writeSlot = async (id: ManualId, file: SaveFile, done: string): Promise<void> => {
    if (!ctx.manual) return;
    await saveToSlot(ctx.manual, id, file);
    importing = null;
    notice = done;
    ctx.onChanged();
    await draw();
  };

  root.onclick = async (e: MouseEvent): Promise<void> => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!t) return;
    const d = t.dataset;
    if (d.close !== undefined) return close();
    if (d.load) return loadRow(d.load as SlotId);
    if (d.save) return writeSlot(d.save as ManualId, ctx.makeFile(), tr('Saved.'));
    if (d.replace && importing) return writeSlot(d.replace as ManualId, importing, tr('Imported.'));
    if (d.export) {
      const { rows } = await listSlots(ctx.storage, ctx.manual);
      const r = rows.find((x) => x.id === d.export);
      if (r?.rec) download(r.id, r.rec.file);
      return;
    }
    if (d.delete) {
      deleting = d.delete as ManualId;
      clearTimeout(deleteTimer);
      // The question stays four seconds, then the row goes back to normal (plan §5.4)
      deleteTimer = window.setTimeout(() => { deleting = null; void draw(); }, 4000);
      return draw();
    }
    if (d.confirm && ctx.manual) {
      await ctx.manual.remove(d.confirm as ManualId);
      deleting = null;
      clearTimeout(deleteTimer);
      notice = tr('Deleted.');
      ctx.onChanged();
      return draw();
    }
    if (d.import) pickImport();
  };

  /** Import: into the first empty manual slot, or, when all are full, the user picks the slot to replace (plan §5.4) */
  const pickImport = (): void => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f || !ctx.manual) return;
      const parsed = parseSaveFile(await f.text());
      if (!parsed.ok) {
        notice = parsed.reason === 'newer' ? tr('Made with a newer version') : tr('Not a ship or save file');
        return draw();
      }
      const { rows } = await listSlots(ctx.storage, ctx.manual);
      const empty = MANUAL_IDS.find((id) => !rows.find((r) => r.id === id)?.rec);
      if (empty) return writeSlot(empty, parsed.file, tr('Imported.'));
      importing = parsed.file;
      notice = '';
      return draw();
    };
    input.click();
  };

  root.hidden = false;
  document.addEventListener('keydown', onKey, true);
  await draw();
}
