// Seeds for new games (M3, Main menu plan §5.3): the seed field takes a number or any text.
// - empty: no seed given (the caller rolls a random number)
// - digits only: that number ("00042" is 42)
// - any other text: its FNV-1a hash, mod 99 999, plus 1 ("kestrel" always gives the same run)

const MOD_NUMBER = 4294967296; // the generator takes 32 bits
const HASH_MOD = 99999;

/** The seed a text gives, or null when the text is empty (the caller picks a random one). */
export function seedFromText(text: string): number | null {
  const t = text.trim();
  if (t === '') return null;
  if (/^\d+$/.test(t)) return Number(t) % MOD_NUMBER;
  return (fnv1a(t) % HASH_MOD) + 1;
}

/** FNV-1a, 32-bit, of the text's UTF-8 bytes. */
export function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(text)) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
