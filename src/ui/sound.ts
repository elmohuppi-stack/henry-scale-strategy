// Sound effects. Short clips from public/audio, played through the Web Audio API.
// The mapping from ship log entries to sounds is pure, so the tests run without a browser.
// Sound starts only after the first click or key press (browsers block audio before that).

import type { LogEntry } from '../sim/log';

export type SoundName =
  | 'click' | 'alarm' | 'warning' | 'fire' | 'impact' | 'zap' | 'sparks' | 'hiss' | 'reactor'
  | 'door' | 'doorclose' | 'hurt' | 'death' | 'error' | 'chime' | 'cloth' | 'tick';

/** File in public/audio for each sound (see public/audio/CREDITS.md for the sources). */
export const SOUND_FILES: Record<SoundName, string> = {
  click: 'click.ogg', alarm: 'alarm.ogg', warning: 'warning.ogg', fire: 'fire.ogg', impact: 'impact.ogg',
  zap: 'zap.ogg', sparks: 'sparks.ogg', hiss: 'hiss.ogg', reactor: 'reactor.ogg', door: 'door.ogg',
  doorclose: 'doorclose.ogg', hurt: 'hurt.ogg', death: 'death.ogg', error: 'error.ogg', chime: 'chime.ogg',
  cloth: 'cloth.ogg', tick: 'tick.ogg',
};

/** Loudest level per sound (0 to 1), before the master volume. */
const GAIN: Partial<Record<SoundName, number>> = { click: 0.35, tick: 0.35, alarm: 0.5, warning: 0.45 };
const DEFAULT_GAIN = 0.6;

/** Minimum time between two plays of the same sound, in ms. Alarms repeat less often. */
const MIN_GAP_MS: Partial<Record<SoundName, number>> = { alarm: 1500, warning: 800, click: 40, tick: 40 };
const DEFAULT_GAP_MS = 120;

/** Most sounds started in one frame, so a busy simulation does not pile up noise. */
export const MAX_PER_FRAME = 3;

/** Log entries by exact title. Titles with a crew or machine name in them fall back to the severity rule. */
const BY_TITLE: Record<string, SoundName | null> = {
  'Fire': 'fire',
  'Fire spreading': 'fire',
  'Fire out': 'tick',
  'Micrometeorite strike': 'impact',
  'Cable damage': 'zap',
  'Cable cut': 'zap',
  'Cable repaired': 'sparks',
  'Breach sealed': 'sparks',
  'Hull plated': 'sparks',
  'Hull breach': 'hiss',
  'Air lost': 'hiss',
  'Vacuum': 'hiss',
  'Reactor fluctuation': 'reactor',
  'Reactor stable': 'chime',
  'Reactor stabilized': 'chime',
  'Goal reached': 'chime',
  'Tank burst': 'impact',
  'Room opened': 'door',
  'Door seal lifted': 'doorclose',
  'Airlock forced': 'door',
  'Airlock error': 'error',
  'Job failed': 'error',
  'No EVA suit': 'error',
  'Electrolyser running': 'tick',
  'Electrolyser stopped': 'tick',
  'Pressure restored': 'tick',
  'Jettisoned': 'cloth',
  'Rescued': 'cloth',
  'Rescue': 'cloth',
  'All crew lost': 'death',
};

/** What to play for a log entry, or null for silence. Explicit titles win; otherwise the severity decides. */
export function soundForLogEntry(e: Pick<LogEntry, 'cat' | 'sev' | 'title'>): SoundName | null {
  if (e.cat === 'day') return null;
  if (e.title in BY_TITLE) return BY_TITLE[e.title];
  if (e.cat === 'death') return 'death';
  if (/ died$/.test(e.title)) return 'death';
  if (/ (burned|hit|collapsed|: .* lost)$/.test(e.title) || e.title.includes(': ')) return 'hurt';
  if (e.sev === 'danger') return 'alarm';
  if (e.sev === 'warn') return 'warning';
  return null;
}

/** Sounds for the entries after lastId, in order. Entries with an id not above lastId are skipped. */
export function soundsForNewEntries(log: readonly LogEntry[], lastId: number): { names: SoundName[]; lastId: number } {
  const names: SoundName[] = [];
  let top = lastId;
  // A new game or a loaded save starts its ids again: follow the new log without playing its old entries
  const newest = log.length ? log[log.length - 1].id : 0;
  if (newest < lastId) return { names, lastId: newest };
  for (const e of log) {
    if (e.id <= lastId) continue;
    top = Math.max(top, e.id);
    const n = soundForLogEntry(e);
    if (n) names.push(n);
  }
  return { names, lastId: top };
}

/** Three levels (M5, plan §5.5): master, sound effects and interface sounds, each 0 to 1, and a mute for everything */
export interface SoundPrefs { master: number; sfx: number; ui: number; muted: boolean }
export const SOUND_KEY = 'scale.sound';
export const DEFAULT_PREFS: SoundPrefs = { master: 0.5, sfx: 1, ui: 1, muted: false };
/** Interface sounds: clicks, ticks, errors and the chime. Everything else is a sound effect (plan §5.5). */
export const UI_SOUNDS: ReadonlySet<SoundName> = new Set<SoundName>(['click', 'tick', 'error', 'chime']);
export function channelOf(name: SoundName): 'ui' | 'sfx' {
  return UI_SOUNDS.has(name) ? 'ui' : 'sfx';
}

/** Reads the saved preferences. Anything missing or broken gives the defaults. */
export function parsePrefs(raw: string | null): SoundPrefs {
  if (!raw) return { ...DEFAULT_PREFS };
  try {
    const v = JSON.parse(raw) as Partial<SoundPrefs> & { volume?: unknown };
    const level = (x: unknown, fallback: number): number => typeof x === 'number' && isFinite(x) ? Math.min(1, Math.max(0, x)) : fallback;
    // Older prefs had one volume ("volume"): it becomes the master level (plan §5.5)
    const master = level(v.master, level(v.volume, DEFAULT_PREFS.master));
    return { master, sfx: level(v.sfx, DEFAULT_PREFS.sfx), ui: level(v.ui, DEFAULT_PREFS.ui), muted: v.muted === true };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

// ---- Playback (browser only; nothing here runs at import time) ----

let prefs: SoundPrefs = { ...DEFAULT_PREFS };
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let sfxGain: GainNode | null = null;
let uiGain: GainNode | null = null;
const buffers = new Map<SoundName, AudioBuffer>();
const lastPlayed = new Map<SoundName, number>();
let frameCount = 0;
let frameStarted = 0;

/** Loads the saved preferences. Call once at start-up. */
export function initSound(storage: Pick<Storage, 'getItem'>): void {
  prefs = parsePrefs(storage.getItem(SOUND_KEY));
}

export function soundPrefs(): SoundPrefs {
  return { ...prefs };
}

export function setSoundPrefs(next: Partial<SoundPrefs>, storage?: Pick<Storage, 'setItem'>): void {
  prefs = { ...prefs, ...next };
  applyGains();
  try { storage?.setItem(SOUND_KEY, JSON.stringify(prefs)); } catch { /* full or blocked */ }
}

/** Creates the audio context and loads every clip. Must run from a user gesture. Safe to call again. */
export function unlockSound(): void {
  if (ctx) { if (ctx.state === 'suspended') void ctx.resume(); return; }
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.connect(ctx.destination);
  sfxGain = ctx.createGain();
  sfxGain.connect(master);
  uiGain = ctx.createGain();
  uiGain.connect(master);
  applyGains();
  for (const name of Object.keys(SOUND_FILES) as SoundName[]) void loadClip(name);
}

/** The levels as gains: the mute silences everything; the channels scale their own sounds. */
function applyGains(): void {
  if (!master) return;
  master.gain.value = prefs.muted ? 0 : prefs.master;
  if (sfxGain) sfxGain.gain.value = prefs.sfx;
  if (uiGain) uiGain.gain.value = prefs.ui;
}

async function loadClip(name: SoundName): Promise<void> {
  if (!ctx) return;
  try {
    const res = await fetch(new URL(`audio/${SOUND_FILES[name]}`, document.baseURI).href);
    if (!res.ok) return;
    const data = await res.arrayBuffer();
    buffers.set(name, await ctx.decodeAudioData(data));
  } catch {
    // A clip that fails to load is just silent
  }
}

/** Plays one sound now, unless it is muted, not loaded yet, or played too recently. */
export function playSound(name: SoundName): void {
  if (!ctx || !master || !sfxGain || !uiGain || prefs.muted || ctx.state !== 'running') return;
  const buf = buffers.get(name);
  if (!buf) return;
  const now = performance.now();
  if (now - (lastPlayed.get(name) ?? -Infinity) < (MIN_GAP_MS[name] ?? DEFAULT_GAP_MS)) return;
  // Frame budget: at most MAX_PER_FRAME sounds in one animation frame
  if (now - frameStarted > 16) { frameStarted = now; frameCount = 0; }
  if (frameCount >= MAX_PER_FRAME) return;
  frameCount++;
  lastPlayed.set(name, now);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = GAIN[name] ?? DEFAULT_GAIN;
  src.connect(g).connect(channelOf(name) === 'ui' ? uiGain : sfxGain);
  src.start();
}

/** Plays the sounds for log entries that are new since lastId. Returns the new last id. */
export function playLogSounds(log: readonly LogEntry[], lastId: number): number {
  const { names, lastId: top } = soundsForNewEntries(log, lastId);
  const seen = new Set<SoundName>();
  for (const n of names) {
    if (seen.has(n)) continue;
    seen.add(n);
    playSound(n);
  }
  return top;
}
