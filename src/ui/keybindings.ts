// Keyboard actions and their keys (M5.5). One list of actions; each has a default key or none.
// Pure: storage is passed in, so the tests need no browser. Keys match by the letter typed, not the key position.

export interface ActionDef { id: string; name: string; group: string; key: string | null }

export const ACTIONS: ActionDef[] = [
  { id: 'pause', name: 'Pause / resume', group: 'Simulation', key: ' ' },
  { id: 'speed1', name: 'Speed 1×', group: 'Simulation', key: '1' },
  { id: 'speed3', name: 'Speed 3×', group: 'Simulation', key: '2' },
  { id: 'speed9', name: 'Speed 9×', group: 'Simulation', key: '3' },
  { id: 'speed15', name: 'Speed 15×', group: 'Simulation', key: '4' },
  { id: 'view', name: 'Switch view', group: 'View', key: 'v' },
  { id: 'center', name: 'Center the ship', group: 'View', key: 'f' },
  { id: 'grid', name: 'Show grid', group: 'View', key: 'g' },
  { id: 'help', name: 'Controls window', group: 'View', key: '?' },
  { id: 'tool.select', name: 'Select', group: 'Tools', key: 's' },
  { id: 'tool.floor', name: 'Place floor', group: 'Tools', key: null },
  { id: 'tool.floor-remove', name: 'Remove floor', group: 'Tools', key: null },
  { id: 'tool.wall', name: 'Draw wall', group: 'Tools', key: null },
  { id: 'tool.wall-remove', name: 'Remove wall', group: 'Tools', key: null },
  { id: 'tool.door', name: 'Place door', group: 'Tools', key: null },
  { id: 'tool.airlock', name: 'Place airlock door', group: 'Tools', key: null },
  { id: 'tool.door-remove', name: 'Remove door', group: 'Tools', key: null },
  { id: 'tool.hull', name: 'Plate hull', group: 'Tools', key: null },
  { id: 'tool.hull-remove', name: 'Remove hull plating', group: 'Tools', key: null },
  { id: 'tool.machine', name: 'Place machine', group: 'Tools', key: null },
  { id: 'tool.machine-remove', name: 'Remove machine', group: 'Tools', key: null },
  { id: 'tool.cable', name: 'Lay cable', group: 'Tools', key: 'k' },
  { id: 'tool.pipe', name: 'Lay O2 pipe', group: 'Tools', key: 'l' },
  { id: 'tool.co2pipe', name: 'Lay CO2 pipe', group: 'Tools', key: null },
  { id: 'tool.cut', name: 'Cut cable (test)', group: 'Tools', key: 'j' },
  { id: 'tool.repair', name: 'Repair', group: 'Tools', key: 'h' },
  { id: 'tool.grab', name: 'Grab ice', group: 'Tools', key: 'i' },
  { id: 'rotate', name: 'Rotate machine', group: 'Machines', key: 'r' },
  { id: 'state', name: 'Switch machine state', group: 'Machines', key: 'e' },
  { id: 'rect', name: 'Rectangle shape (floor)', group: 'Shapes', key: 'b' },
  { id: 'brushDown', name: 'Smaller brush', group: 'Shapes', key: '[' },
  { id: 'brushUp', name: 'Larger brush', group: 'Shapes', key: ']' },
  { id: 'breach', name: 'Random breach (test)', group: 'Test tools', key: 'x' },
  { id: 'seal', name: 'Seal all breaches (test)', group: 'Test tools', key: 'c' },
  { id: 'cutRandom', name: 'Cut random cable (test)', group: 'Test tools', key: 'y' },
];

/** Action id → key (a single character, or ' ' for space), or null for no key */
export type KeyMap = Record<string, string | null>;

export interface KeyStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const KEYMAP_STORAGE = 'raumschiff-dreieck:keys';

export function defaultKeyMap(): KeyMap {
  return Object.fromEntries(ACTIONS.map((a) => [a.id, a.key]));
}

/** The key as stored: letters lower case, space stays a space. */
export function normaliseKey(key: string): string {
  return key.length === 1 ? key.toLowerCase() : key;
}

/** The action bound to a typed key, if any. */
export function actionForKey(map: KeyMap, key: string): string | undefined {
  const k = normaliseKey(key);
  return Object.keys(map).find((id) => map[id] === k);
}

/** The action that already uses `key` (other than `id`), or null. */
export function clashOf(map: KeyMap, id: string, key: string): string | null {
  const k = normaliseKey(key);
  return Object.keys(map).find((other) => other !== id && map[other] === k) ?? null;
}

/**
 * Gives `id` the key. If another action has it, that action gets the old key of `id` when `swap` is true,
 * and loses its key otherwise.
 */
export function assignKey(map: KeyMap, id: string, key: string, swap: boolean): void {
  const k = normaliseKey(key);
  const other = clashOf(map, id, k);
  if (other !== null) map[other] = swap ? map[id] : null;
  map[id] = k;
}

/** Keys from storage, merged with the defaults. Unknown actions and broken values are ignored. */
export function loadKeyMap(store?: KeyStore): KeyMap {
  const map = defaultKeyMap();
  let raw: string | null = null;
  try { raw = store?.getItem(KEYMAP_STORAGE) ?? null; } catch { raw = null; }
  if (!raw) return map;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    for (const id of Object.keys(map)) {
      const v = data[id];
      if (v === null) map[id] = null;
      else if (typeof v === 'string' && v.length === 1) map[id] = normaliseKey(v);
    }
  } catch {
    return defaultKeyMap();
  }
  return map;
}

export function saveKeyMap(map: KeyMap, store?: KeyStore): void {
  try { store?.setItem(KEYMAP_STORAGE, JSON.stringify(map)); } catch { /* storage full or blocked: keys last for this session */ }
}

/** A readable name for a key: "Space" for ' ', the letter upper case, "—" for none. */
export function keyLabel(key: string | null): string {
  if (key === null) return '—';
  if (key === ' ') return 'Space';
  return key.length === 1 ? key.toUpperCase() : key;
}
