// Test helper: puts an EVA set on a crew member (equipment framework E1). Items are spawned in the sim's store.
import { EVA_SET, equip, ITEMS, spawnItem } from '../../src/sim/items';
import type { CrewMember } from '../../src/sim/crew';
import type { SimState } from '../../src/sim/world';

/** Wears a full EVA set with `air` in the torso piece. Returns the uids in EVA_SET order. */
export function wearEva(sim: SimState, c: CrewMember, air: number): number[] {
  const uids = EVA_SET.map((def) => spawnItem(sim, def));
  EVA_SET.forEach((def, i) => equip(c.equipment, ITEMS[def], uids[i]));
  sim.items[uids[EVA_SET.indexOf('eva_torso')]].air = air;
  return uids;
}

/** The air of the worn torso piece */
export function torsoAir(sim: SimState, c: CrewMember): number {
  const uid = c.equipment['torso.vest'];
  return uid === undefined ? 0 : sim.items[uid].air ?? 0;
}
