// Contamination (M5c): a value per floor triangle, in percent, like air. Corpses release it on their triangle,
// more as they decay. It spreads to neighbors inside a room and through open doors only, and slowly fades.
// Numbers are placeholders.

import type { Corpse } from './crew';
import { decayStage } from './crew';

/** Percent per real second added on the corpse's triangle, by decay stage (fresh … skeletal) */
export const CONTAM_PER_STAGE = [0, 4, 8, 12];
/** Share of the difference that moves between two neighbors per second */
const SPREAD_PER_S = 0.3;
/** Share of the contamination that fades per second */
const FADE_PER_S = 0.01;
/** Values below this are dropped (numerical dust only; small values still spread to distant triangles) */
const MIN = 1e-6;

/**
 * One step of contamination. `pairs` are the neighboring floor triangles ([a, b, edge, isDoor]);
 * `closedDoors` are doors that do not let it through.
 */
export function stepContamination(
  contam: Record<string, number>,
  corpses: Corpse[],
  pairs: [string, string, string, boolean][],
  closedDoors: Set<string>,
  dt: number,
): void {
  // Nothing to do on a ship without corpses and without contamination (most of the time)
  if (corpses.length === 0 && Object.keys(contam).length === 0) return;
  for (const c of corpses) {
    const add = CONTAM_PER_STAGE[decayStage(c.age)] * dt;
    contam[c.cell] = Math.min(100, (contam[c.cell] ?? 0) + add);
  }
  const delta = new Map<string, number>();
  for (const [a, b, edge] of pairs) {
    if (closedDoors.has(edge)) continue;
    const diff = (contam[b] ?? 0) - (contam[a] ?? 0);
    if (diff === 0) continue;
    const f = diff * SPREAD_PER_S * dt;
    delta.set(a, (delta.get(a) ?? 0) + f);
    delta.set(b, (delta.get(b) ?? 0) - f);
  }
  for (const [k, d] of delta) contam[k] = (contam[k] ?? 0) + d;
  for (const k of Object.keys(contam)) {
    const v = contam[k] * (1 - FADE_PER_S * dt);
    if (v < MIN) delete contam[k];
    else contam[k] = v;
  }
}
