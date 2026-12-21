import { describe, expect, it } from 'vitest';
import { createDefaultShip } from '../src/sim/defaultShip';
import { createSim, DT, stepSim, syncSim, type SimState } from '../src/sim/world';
import { seeded } from '../src/sim/rng';
import { condition } from '../src/sim/crew';
import { SUIT_O2 } from '../src/sim/constants';
import { Ship } from '../src/sim/ship';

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

function lockerAnchors(ship: Ship): string[] {
  return [...ship.machines].filter(([, t]) => t === 'anzugspind').map(([a]) => a);
}

describe('suit lockers (SM6 phase 6)', () => {
  it('the example ship has one locker, built with two full suits', () => {
    const { ship, sim } = setup();
    const anchors = lockerAnchors(ship);
    expect(anchors.length).toBe(1);
    expect(sim.lockers[anchors[0]]).toEqual([SUIT_O2, SUIT_O2]);
  });

  it('a powered locker refills an empty suit from the air of its room', () => {
    const { ship, sim } = setup();
    const a = lockerAnchors(ship)[0];
    expect(sim.powered.has(a)).toBe(true);
    const room = ship.roomAt(a)!;
    sim.lockers[a] = [0, SUIT_O2];
    const before = sim.o2[room.anchor];
    stepSim(ship, sim, DT);
    expect(sim.lockers[a][0]).toBeGreaterThan(0);
    expect(sim.o2[room.anchor]).toBeLessThan(before);
  });

  it('a removed locker loses its suits', () => {
    const { ship, sim } = setup();
    const a = lockerAnchors(ship)[0];
    ship.removeMachineAt(a);
    stepSim(ship, sim, DT);
    expect(sim.lockers[a]).toBeUndefined();
  });

  it('the suits are saved with the ship and come back', () => {
    const { ship, sim } = setup();
    const a = lockerAnchors(ship)[0];
    sim.lockers[a] = [42, SUIT_O2];
    const back = Ship.fromJSON(JSON.parse(JSON.stringify(ship.toJSON())));
    expect(back.crewState?.lockers?.[a]).toEqual([42, SUIT_O2]);
  });
});

describe('wearing a suit (SM6 phase 6)', () => {
  it('a suited crew member breathes from the suit, not the room, and is protected in vacuum', () => {
    const { ship, sim } = setup();
    const c = sim.crew[0];
    c.suit = { air: SUIT_O2 };
    setAir(ship, sim, c.cell, 0);
    stepSim(ship, sim, DT);
    expect(c.suit!.air).toBeLessThan(SUIT_O2);
    expect(condition(c, 'decompression')).toBe(0);
    expect(condition(c, 'suffocation')).toBe(0);
  });

  it('a suit with no air left gives no protection', () => {
    const { ship, sim } = setup();
    const c = sim.crew[0];
    c.suit = { air: 0 };
    setAir(ship, sim, c.cell, 0);
    stepSim(ship, sim, DT);
    expect(condition(c, 'decompression')).toBeGreaterThan(0);
  });
});
