import { describe, expect, it } from 'vitest';
import { DE } from '../src/ui/i18n';

// The sources of the menu files, read at build time
const sources = import.meta.glob(['../src/menu/*.ts', '../src/credits.ts', '../src/ui/newGame.ts'], {
  query: '?raw', import: 'default', eager: true,
}) as Record<string, string>;

/** Every tr('...') key in the menu files */
function menuKeys(): string[] {
  const keys = new Set<string>();
  for (const src of Object.values(sources)) {
    for (const m of src.matchAll(/tr\('((?:[^'\\]|\\.)*)'/g)) keys.add(m[1].replace(/\\'/g, "'"));
  }
  return [...keys].sort();
}

describe('German menu text (M5/M6)', () => {
  it('every tr() key in the menu files has a German entry', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(5);
    const missing = menuKeys().filter((k) => !(k in DE));
    expect(missing).toEqual([]);
  });
});
