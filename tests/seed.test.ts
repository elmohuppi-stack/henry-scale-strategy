import { describe, expect, it } from 'vitest';
import { fnv1a, seedFromText } from '../src/sim/seed';

describe('seeds from text (M3)', () => {
  it('empty text gives no seed, so the caller rolls a random one', () => {
    expect(seedFromText('')).toBeNull();
    expect(seedFromText('   ')).toBeNull();
  });
  it('digits give that number: "00042" is 42', () => {
    expect(seedFromText('42')).toBe(42);
    expect(seedFromText('00042')).toBe(42);
    expect(seedFromText(' 7 ')).toBe(7);
  });
  it('other text gives the same number every time, in 1..99 999', () => {
    const a = seedFromText('kestrel');
    expect(a).toBe(seedFromText('kestrel'));
    expect(a).not.toBeNull();
    expect(a!).toBeGreaterThanOrEqual(1);
    expect(a!).toBeLessThanOrEqual(99999);
    expect(seedFromText('kestrel')).not.toBe(seedFromText('Kestrel'));
  });
  it('FNV-1a matches the known test vector for "a"', () => {
    expect(fnv1a('a')).toBe(0xe40c292c);
  });
});
