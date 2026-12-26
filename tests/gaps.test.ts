import { describe, expect, it } from 'vitest';
import { createDefaultShip } from './helpers/exampleShip';
import { createSim, DT, stepSim, syncSim } from '../src/sim/world';
import { seeded } from '../src/sim/rng';
import { injure } from '../src/sim/body';
import { isAlive } from '../src/sim/crew';
import { stepEdges, type Walkable } from '../src/sim/path';
import { EVA_O2 } from '../src/sim/constants';
import { parseCell } from '../src/sim/grid';
import { wearEva, torsoAir } from './helpers/eva';
import { applyOrder } from '../src/sim/orders';

/** Turns off the machines that use power and are not the reactor, the suit lockers, the tanks or the air machines, so the lockers have power. */
function lockersOnly(ship: ReturnType<typeof createDefaultShip>): void {
  const keep = new Set(['reaktor', 'kuehler', 'anzugspind', 'o2tank', 'co2tank', 'o2auslass', 'co2ansaug', 'o2ansaug', 'co2einlass', 'luftpumpe', 'terminal']);
  for (const [a, t] of ship.machines) if (!keep.has(t)) ship.setState(a, 'aus');
}

function setup() {
  const ship = createDefaultShip();
  const sim = createSim(ship, seeded(21));
  syncSim(ship, sim);
  stepSim(ship, sim, DT); // power first
  return { ship, sim };
}

describe('smaller SM6 gaps (phases 1 to 9)', () => {
  it('a held airlock door is impassable for paths (SM6 phase 7)', () => {
    const { ship } = setup();
    const w: Walkable = { closedDoors: new Set(), occ: new Map() };
    // The first open step of some triangle: hold its edge and check that it is no longer a step
    let pick: { k: string; edge: string } | null = null;
    for (const k of ship.floor) {
      const first = stepEdges(ship, k, w)[0];
      if (first) { pick = { k, edge: first[1] }; break; }
    }
    expect(pick).not.toBeNull();
    const { k, edge } = pick!;
    const held: Walkable = { ...w, held: new Set([edge]) };
    expect(stepEdges(ship, k, held).some(([, e]) => e === edge)).toBe(false);
  });

  it('a destroyed vital part is the death cause in the log (SM6 phase 1)', () => {
    const { ship, sim } = setup();
    const c = sim.crew[1];
    injure(c.body, 'heart', 5, 'vacuum');
    for (let i = 0; i < 40 && isAlive(c); i++) stepSim(ship, sim, DT);
    expect(isAlive(c)).toBe(false);
    expect(sim.log.some((e) => e.text.includes('heart destroyed'))).toBe(true);
  });

  it('a crew member with no med bed is not sent to treatment (SM6 phase 4)', () => {
    const { ship, sim } = setup();
    for (const m of ship.machineList()) if (m.type === 'med') ship.removeMachineAt(m.anchor);
    syncSim(ship, sim);
    const c = sim.crew[1];
    injure(c.body, 'torso', 0.3, 'vacuum');
    for (let i = 0; i < 100; i++) stepSim(ship, sim, DT);
    expect(c.action?.kind).not.toBe('treat');
  });

  it('an empty suit in a locker refills from the O2 tanks (SM6 phase 6)', () => {
    const { ship, sim } = setup();
    lockersOnly(ship);
    const locker = ship.machineList().find((m) => m.type === 'anzugspind');
    expect(locker).toBeDefined();
    for (const u of sim.storage[locker!.anchor]) if (sim.items[u].air !== undefined) sim.items[u].air = 0;
    for (let i = 0; i < 20; i++) stepSim(ship, sim, DT);
    expect(sim.storage[locker!.anchor].filter((u) => sim.items[u].air !== undefined).every((u) => sim.items[u].air! > 0)).toBe(true);
  });

  it('a crew member with low air refills the suit they wear at a locker with a free slot (SM6 phase 6)', () => {
    const { ship, sim } = setup();
    lockersOnly(ship);
    const locker = ship.machineList().find((m) => m.type === 'anzugspind');
    expect(locker).toBeDefined();
    const c = sim.crew[1];
    wearEva(sim, c, EVA_O2 * 0.05);
    let best = torsoAir(sim, c);
    for (let i = 0; i < 4000; i++) {
      stepSim(ship, sim, DT);
      best = Math.max(best, torsoAir(sim, c));
      if (best > EVA_O2 * 0.5) break;
    }
    expect(best).toBeGreaterThan(EVA_O2 * 0.5);
  });

  it('an airlock door order makes an airlock door on a wall square, and taking it down leaves open floor (SM6 phase 7)', () => {
    const { ship } = setup();
    const tri = [...ship.wallTiles].find((t) => {
      const [i, j] = parseCell(t);
      return ship.canDoorSquare(`${i},${j}`, true);
    });
    expect(tri).toBeDefined();
    const [i, j] = parseCell(tri!);
    const sq = `${i},${j}`;
    expect(applyOrder(ship, { mode: 'build', what: 'airlockDoor', key: sq })).toBe(true);
    expect(ship.doorAt(sq)?.airlock).toBe(true);
    expect(applyOrder(ship, { mode: 'decon', what: 'airlockDoor', key: sq })).toBe(true);
    expect(ship.doorAt(sq)).toBeUndefined();
  });
});
