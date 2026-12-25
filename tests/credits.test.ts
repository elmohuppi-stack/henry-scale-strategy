import { describe, expect, it } from 'vitest';
import creditsMd from 'virtual:credits-md';
import { parseSoundCredits } from '../src/menu/credits';
import { MADE_BY } from '../src/credits';

// Every clip in public/audio, found at build time
const clips = Object.keys(import.meta.glob('../public/audio/*.{ogg,mp3,wav}'))
  .map((p) => p.split('/').pop() ?? p);

describe('credits (M5)', () => {
  it('every clip in public/audio is named in CREDITS.md', () => {
    expect(clips.length).toBeGreaterThan(0);
    const rows = parseSoundCredits(creditsMd).map((r) => r.files).join(' | ');
    for (const clip of clips) {
      const base = clip.replace(/\.[a-z0-9]+$/, '');
      expect(rows, `${clip} is missing from CREDITS.md`).toContain(base);
    }
  });
  it('the table rows are read as file, source and licence', () => {
    const rows = parseSoundCredits(creditsMd);
    expect(rows.length).toBeGreaterThanOrEqual(7);
    expect(rows[0].files).toBe('click, error, tick');
    expect(rows[0].licence).toBe('CC0');
  });
  it('the "Made by" line is present', () => {
    expect(MADE_BY.length).toBeGreaterThan(0);
  });
});
