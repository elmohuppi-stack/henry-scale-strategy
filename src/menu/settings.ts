// Settings (M5, Main menu plan §5.5): the three volume levels, mute, auto-pause, language and key bindings.
// Changes apply at once and are saved at once. Each slider plays a sample when it is released, so the level can be heard.

import { playSound, type SoundPrefs } from '../ui/sound';
import { tr, type Lang } from '../ui/i18n';

export interface SettingsContext {
  root: HTMLElement;
  prefs(): SoundPrefs;
  setPrefs(p: Partial<SoundPrefs>): void;
  autopause(): boolean;
  setAutopause(on: boolean): void;
  lang: Lang;
  /** Changing the language: the caller saves the game if one is running, then reloads the page */
  setLang(lang: Lang): void;
  /** Opens the key bindings (the help window) */
  onEditKeys(): void;
  onClose(): void;
}

/** Opens the Settings card in ctx.root. Esc or Close shuts it. */
export function openSettings(ctx: SettingsContext): void {
  const { root } = ctx;
  const close = (): void => {
    root.hidden = true;
    root.innerHTML = '';
    root.onclick = null;
    root.oninput = null;
    root.onchange = null;
    document.removeEventListener('keydown', onKey, true);
    ctx.onClose();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (!root.hidden && e.key === 'Escape') { e.preventDefault(); close(); }
  };
  const pct = (v: number): string => `${Math.round(v * 100)} %`;
  const slider = (key: 'master' | 'sfx' | 'ui', label: string): string => {
    const v = ctx.prefs()[key];
    return `<label class="setting"><span>${tr(label)}</span>
      <span class="setting-ctl"><input type="range" min="0" max="100" step="5" value="${Math.round(v * 100)}" data-level="${key}"><output data-out="${key}">${pct(v)}</output></span></label>`;
  };
  const draw = (): void => {
    const p = ctx.prefs();
    root.innerHTML = `<div class="modal-card" role="dialog" aria-label="${tr('Settings')}" style="width:440px">
      <h2>${tr('Settings')}</h2>
      <h3>${tr('Sound')}</h3>
      ${slider('master', 'Master volume')}
      ${slider('sfx', 'Sound effects')}
      ${slider('ui', 'Interface sounds')}
      <label class="setting"><span>${tr('Mute all')}</span><span class="setting-ctl"><input type="checkbox" data-mute${p.muted ? ' checked' : ''}></span></label>
      <h3>${tr('Game')}</h3>
      <label class="setting"><span>${tr('Auto-pause on danger alerts')}</span><span class="setting-ctl"><input type="checkbox" data-autopause${ctx.autopause() ? ' checked' : ''}></span></label>
      <h3>${tr('Language')}</h3>
      <div class="seg" role="group">
        <button data-lang="en"${ctx.lang === 'en' ? ' class="on"' : ''}>English</button>
        <button data-lang="de"${ctx.lang === 'de' ? ' class="on"' : ''}>Deutsch</button>
      </div>
      <small class="dim">${tr('Changing the language reloads the page.')}</small>
      <h3>${tr('Keys')}</h3>
      <button data-keys>${tr('Edit keys…')}</button>
      <div class="modal-foot"><span style="flex:1"></span><button data-close>${tr('Close')}</button></div>
    </div>`;
  };

  root.oninput = (e: Event) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.level) {
      const key = t.dataset.level as 'master' | 'sfx' | 'ui';
      ctx.setPrefs({ [key]: Number(t.value) / 100 });
      const out = root.querySelector(`[data-out="${key}"]`);
      if (out) out.textContent = pct(ctx.prefs()[key]);
    }
  };
  root.onchange = (e: Event) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.level) {
      // The sample a slider plays on release: an interface click for UI, an impact for effects, both for master
      const key = t.dataset.level;
      if (key === 'ui') playSound('click');
      else if (key === 'sfx') playSound('impact');
      else { playSound('click'); playSound('impact'); }
    } else if (t.hasAttribute('data-mute')) {
      ctx.setPrefs({ muted: t.checked });
    } else if (t.hasAttribute('data-autopause')) {
      ctx.setAutopause(t.checked);
    }
  };
  root.onclick = (e: MouseEvent) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!t) return;
    if (t.dataset.close !== undefined) return close();
    if (t.dataset.lang) {
      const lang = t.dataset.lang === 'de' ? 'de' : 'en';
      if (lang !== ctx.lang) ctx.setLang(lang);
      return;
    }
    if (t.dataset.keys !== undefined) { ctx.onEditKeys(); }
  };

  root.hidden = false;
  document.addEventListener('keydown', onKey, true);
  draw();
  root.querySelector<HTMLInputElement>('input[type=range]')?.focus();
}
