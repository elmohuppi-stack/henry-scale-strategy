// Electrolyser (SM6 phase 8). It splits water into O2 and stores it in the O2 tanks on its own network, until the
// tanks reach its fill target. It keeps the last ELECTRO_WATER_RESERVE litres for drinking. Numbers are placeholders.

import {
  DAY_SECONDS, ELECTRO_FILL_TARGET, ELECTRO_HYSTERESIS, ELECTRO_L_PER_DAY, ELECTRO_O2_PER_L, ELECTRO_WATER_RESERVE,
  TANK_CAPACITY,
} from './constants';
import { outputFactor } from './health';
import { writeLog } from './log';
import type { Ship } from './ship';
import type { SimState } from './world';

/**
 * One water step for every electrolyser. `net` is the O2 network of each triangle (from the topology);
 * `powered` is the set of machines with power in this step.
 *
 * Two states are kept, both outside the save: sim.electroWant (the tanks and water ask for O2) and sim.electroOn
 * (it actually runs: wanted, switched on and powered). The power step reads electroWant, not electroOn, so that
 * shedding the electrolyser does not switch its load off and on again every step.
 */
export function electrolysisStep(ship: Ship, sim: SimState, net: Map<string, number>, powered: Set<string>, dt: number): void {
  for (const m of ship.machineList()) {
    if (m.type !== 'elektrolyse') continue;
    const anchor = m.anchor;
    const wasOn = sim.electroOn[anchor] === true;
    const group = net.get(anchor);
    const tanks = Object.keys(sim.tanks).filter((a) => sim.tankGas?.[a] === 'o2' && net.get(a) === group);
    const cap = tanks.length * TANK_CAPACITY;
    const have = tanks.reduce((s, a) => s + sim.tanks[a], 0);
    const share = cap > 0 ? have / cap : 0;
    const target = ship.electroTarget.get(anchor) ?? ELECTRO_FILL_TARGET;
    // Hysteresis: stop at the target, start again only well below it, and never into the water reserve
    let want = sim.electroWant[anchor] === true;
    if (want && (share >= target || sim.water <= ELECTRO_WATER_RESERVE)) want = false;
    else if (!want && tanks.length > 0 && share < target - ELECTRO_HYSTERESIS && sim.water > ELECTRO_WATER_RESERVE) want = true;
    sim.electroWant[anchor] = want;

    const healthy = outputFactor(ship.conditionOf(anchor)) > 0;
    const run = want && m.state === 'aktiv' && healthy && powered.has(anchor);
    if (!run) {
      if (wasOn) writeLog(sim, { cat: 'system', sev: 'info', title: 'Electrolyser stopped', text: stopReason(sim, want, powered.has(anchor), healthy) });
      sim.electroOn[anchor] = false;
      continue;
    }
    const make = (ELECTRO_L_PER_DAY * outputFactor(ship.conditionOf(anchor)) * dt) / DAY_SECONDS;
    const liters = Math.min(make, sim.water - ELECTRO_WATER_RESERVE);
    if (!wasOn) writeLog(sim, { cat: 'system', sev: 'info', title: 'Electrolyser running', text: 'The electrolyser is refilling the O2 tanks from water.' });
    sim.electroOn[anchor] = true;
    sim.water -= liters;
    fillTanks(sim, tanks, liters * ELECTRO_O2_PER_L);
  }
}

/** Why the electrolyser stopped, for the log. */
function stopReason(sim: SimState, want: boolean, powered: boolean, healthy: boolean): string {
  if (!healthy) return 'The electrolyser stopped: it is broken and needs a repair.';
  if (!powered && want) return 'The electrolyser stopped: the power is short.';
  if (!want && sim.water <= ELECTRO_WATER_RESERVE) return 'The electrolyser stopped: water is down to the 30 L reserve.';
  return 'The electrolyser stopped: the O2 tanks are full enough.';
}

/** Puts O2 into the tanks of one network, in proportion to each tank's free space. Anything that does not fit is lost. */
function fillTanks(sim: SimState, tanks: string[], amount: number): void {
  const free = tanks.reduce((s, a) => s + Math.max(0, TANK_CAPACITY - sim.tanks[a]), 0);
  if (free <= 0 || amount <= 0) return;
  const put = Math.min(amount, free);
  for (const a of tanks) sim.tanks[a] += put * (Math.max(0, TANK_CAPACITY - sim.tanks[a]) / free);
}
