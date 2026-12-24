import { describe, expect, it } from 'vitest';
import { createDefaultShip } from '../src/sim/defaultShip';
import { createSim, DT, stepSim, syncSim, type SimState } from '../src/sim/world';
import { seeded } from '../src/sim/rng';
import { condition } from '../src/sim/crew';
import { EVA_O2 } from '../src/sim/constants';
import { EVA_SET } from '../src/sim/items';
import { Ship } from '../src/sim/ship';
import { torsoAir, wearEva } from './helpers/eva';

function setAir(ship: Ship, sim: SimState, cell: string, kpa: number): void {
  const room = ship.roomAt(cell);
  if (!room) throw new Error('no room at ' + cell);
  sim.o2[room.anchor] = kpa * room.cells.length;
  sim.co2[room.anchor] = 0;
}

function setup() {
  const ship = createDefaultShip();
  const sim = createSim(ship, seeded(11));
  syncSim(ship, sim);
  stepSim(ship, sim, DT); // power first
  return { ship, sim };
}

/**
 * Turns off the machines that are not the reactor, its cooler, the lockers, the tanks or the air machines, and steps once.
 * The example ship draws more than its reactor gives, so the grid sheds its lowest priorities (the lockers among them):
 * these tests of the locker logic need the locker powered.
 */
function lockersPowered(ship: Ship, sim: SimState): void {
  const keep = new Set(['reaktor', 'kuehler', 'anzugspind', 'o2tank', 'co2tank', 'o2auslass', 'co2ansaug', 'o2ansaug', 'co2einlass', 'luftpumpe', 'terminal']);
  for (const [a, t] of ship.machines) if (!keep.has(t)) ship.setState(a, 'aus');
  stepSim(ship, sim, DT);
}

function lockerAnchors(ship: Ship): string[] {
  return [...ship.machines].filter(([, t]) => t === 'anzugspind').map(([a]) => a);
}

describe('suit lockers as storage (SM6 phase 6, equipment E1)', () => {
  it('the example ship has one locker, stocked with two full EVA sets', () => {
    const { ship, sim } = setup();
    const anchors = lockerAnchors(ship);
    expect(anchors.length).toBe(1);
    const list = sim.storage[anchors[0]];
    expect(list.length).toBe(2 * EVA_SET.length);
    const torsos = list.filter((u) => sim.items[u].def === 'eva_torso');
    expect(torsos.map((u) => sim.items[u].air)).toEqual([EVA_O2, EVA_O2]);
  });

  it('a powered locker refills an empty torso piece from the air of its room', () => {
    const { ship, sim } = setup();
    lockersPowered(ship, sim);
    const a = lockerAnchors(ship)[0];
    expect(sim.powered.has(a)).toBe(true);
    const room = ship.roomAt(a)!;
    const torso = sim.storage[a].find((u) => sim.items[u].def === 'eva_torso')!;
    sim.items[torso].air = 0;
    const before = sim.o2[room.anchor];
    stepSim(ship, sim, DT);
    expect(sim.items[torso].air!).toBeGreaterThan(0);
    expect(sim.o2[room.anchor]).toBeLessThan(before);
  });

  it('a removed locker loses its items', () => {
    const { ship, sim } = setup();
    const a = lockerAnchors(ship)[0];
    const uids = [...sim.storage[a]];
    ship.removeMachineAt(a);
    stepSim(ship, sim, DT);
    expect(sim.storage[a]).toBeUndefined();
    for (const u of uids) expect(sim.items[u]).toBeUndefined();
  });

  it('the items and their storage are saved with the ship and come back', () => {
    const { ship, sim } = setup();
    const a = lockerAnchors(ship)[0];
    const uids = wearEva(sim, sim.crew[0], 42);
    sim.storage[a].push(uids[0]);
    const back = Ship.fromJSON(JSON.parse(JSON.stringify(ship.toJSON())));
    expect(back.crewState?.storage[a]).toContain(uids[0]);
    expect(back.crewState?.items[uids[1]].air).toBe(42);
    expect(back.crewState?.crew[0].equipment['torso.vest']).toBe(uids[1]);
  });
});

describe('wearing the EVA set (SM6 phase 6, equipment E1)', () => {
  it('a suited crew member breathes from the torso piece, not the room, and is protected in vacuum', () => {
    const { ship, sim } = setup();
    const c = sim.crew[0];
    wearEva(sim, c, EVA_O2);
    setAir(ship, sim, c.cell, 0);
    stepSim(ship, sim, DT);
    expect(torsoAir(sim, c)).toBeLessThan(EVA_O2);
    expect(condition(c, 'decompression')).toBe(0);
    expect(condition(c, 'suffocation')).toBe(0);
  });

  it('a sealed set with no air left does not decompress, but suffocates in vacuum (plan §4.6)', () => {
    const { ship, sim } = setup();
    const c = sim.crew[0];
    wearEva(sim, c, 0);
    setAir(ship, sim, c.cell, 0);
    stepSim(ship, sim, DT);
    expect(condition(c, 'decompression')).toBe(0);
    expect(condition(c, 'suffocation')).toBeGreaterThan(0);
  });

  it('a worn set with little air goes to a storage that refills it', () => {
    const { ship, sim } = setup();
    lockersPowered(ship, sim);
    const c = sim.crew[0];
    wearEva(sim, c, 10); // far below SUIT_RETURN_AT of a full set
    for (let n = 0; n < 600 && torsoAir(sim, c) < EVA_O2 * 0.5; n++) stepSim(ship, sim, DT);
    expect(torsoAir(sim, c)).toBeGreaterThan(EVA_O2 * 0.5);
  });
});
