// Seeded random numbers (Mulberry32, as in the mockup). The same seed replays the same run (SM6 spec p00 §3).
// A generator can be saved (M1 menu): its position is read with rngState and it resumes from that position.

export type Rng = (() => number) & { state?: () => number };

/** A random generator with the given seed (or resumed at a saved state): returns numbers in [0, 1). */
export function seeded(seed: number, state?: number): Rng {
  let a = (state ?? seed) >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng: Rng = next;
  rng.state = () => a;
  return rng;
}

/** The position of a generator made by seeded, or null for any other generator (e.g. Math.random). */
export function rngState(rng: () => number): number | null {
  const s = (rng as Rng).state;
  return typeof s === 'function' ? s() : null;
}
