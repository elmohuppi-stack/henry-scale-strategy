import { describe, expect, it } from 'vitest';
import {
  ACTIONS, actionForKey, assignKey, clashOf, defaultKeyMap, KEYMAP_STORAGE, keyLabel, loadKeyMap, saveKeyMap, type KeyStore,
} from '../src/ui/keybindings';

function memoryStore(initial: Record<string, string> = {}): KeyStore & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
}

describe('keybindings (M5.5)', () => {
  it('the default keys are unique', () => {
    const keys = ACTIONS.map((a) => a.key).filter((k): k is string => k !== null);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('build tools have no key, and speeds are 1 to 4 with space for pause', () => {
    const map = defaultKeyMap();
    expect(map['tool.floor']).toBeNull();
    expect(map['tool.machine']).toBeNull();
    expect(actionForKey(map, ' ')).toBe('pause');
    expect(actionForKey(map, '1')).toBe('speed1');
    expect(actionForKey(map, '4')).toBe('speed15');
  });

  it('keys match by the letter typed, in any case', () => {
    const map = defaultKeyMap();
    expect(actionForKey(map, 'V')).toBe('view');
    expect(actionForKey(map, 'v')).toBe('view');
    expect(actionForKey(map, 'q')).toBeUndefined();
  });

  it('assigning a key that is in use takes it from the other action, or swaps when asked', () => {
    const map = defaultKeyMap();
    expect(clashOf(map, 'view', 'k')).toBe('tool.cable');
    assignKey(map, 'view', 'k', false);
    expect(map.view).toBe('k');
    expect(map['tool.cable']).toBeNull();

    const map2 = defaultKeyMap();
    assignKey(map2, 'view', 'k', true);
    expect(map2.view).toBe('k');
    expect(map2['tool.cable']).toBe('v');
  });

  it('saves and loads; unknown actions and broken values are ignored', () => {
    const store = memoryStore();
    const map = defaultKeyMap();
    assignKey(map, 'center', 'Q', false);
    saveKeyMap(map, store);
    expect(JSON.parse(store.data[KEYMAP_STORAGE]).center).toBe('q');
    expect(loadKeyMap(store).center).toBe('q');

    const broken = memoryStore({ [KEYMAP_STORAGE]: JSON.stringify({ view: 'ab', center: 5, nope: 'z', help: null }) });
    const loaded = loadKeyMap(broken);
    expect(loaded.view).toBe('v');
    expect(loaded.center).toBe('f');
    expect(loaded.help).toBeNull();
    expect(loaded).not.toHaveProperty('nope');
  });

  it('broken storage falls back to the defaults', () => {
    expect(loadKeyMap(memoryStore({ [KEYMAP_STORAGE]: '{not json' }))).toEqual(defaultKeyMap());
    expect(loadKeyMap(undefined)).toEqual(defaultKeyMap());
  });

  it('key labels read well', () => {
    expect(keyLabel(' ')).toBe('Space');
    expect(keyLabel('k')).toBe('K');
    expect(keyLabel(null)).toBe('—');
  });
});
