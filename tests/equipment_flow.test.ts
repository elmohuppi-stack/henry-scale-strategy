// Equipment framework flows (plan §10 checks 2, 7): a v20 save migrates, a vacuum job takes the jacket off and back on,
// and a dead crew member's gear is recovered.
import { describe, expect, it } from 'vitest';
import { createDefaultShip } from '../src/sim/defaultShip';
import { createSim, DT, stepSim, syncSim, type SimState } from '../src/sim/world';
import { seeded } from '../src/sim/rng';
import { deleteItems } from '../src/sim/items';
import { EVA_SET, ITEMS, spawnItem, equip, wornUids, type ItemDef } from '../src/sim/items';
import { EVA_O2 } from '../src/sim/constants';
import { Ship } from '../src/sim/ship';
import { wearEva } from './helpers/eva';

function setup() {
  const ship = createDefaultShip();
  const sim = createSim(ship, seeded(11));
  syncSim(ship, sim);
  stepSim(ship, sim, DT);
  return { ship, sim };
}

function lockersPowered(ship: Ship, sim: SimState): void {
  const keep = new Set(['reaktor', 'kuehler', 'anzugspind', 'o2tank', 'co2tank', 'o2auslass', 'co2ansaug', 'o2ansaug', 'co2einlass', 'luftpumpe', 'terminal']);
  for (const [a, t] of ship.machines) if (!keep.has(t)) ship.setState(a, 'aus');
  stepSim(ship, sim, DT);
}

const jacket: ItemDef = { id: 'test_jacket', name: 'Test jacket', short: 'Jacket', layer: 'vest', covers: ['torso'], color: '#c33', tags: ['clothing'], hidden: true };

describe('save version 21 (plan §4.3, check 2)', () => {
  it('a v20 save with a suited crew member and a locker with one suit loads as worn and stored EVA pieces', () => {
    const { ship } = setup();
    const data = JSON.parse(JSON.stringify(ship.toJSON()));
    const a = [...ship.machines].find(([, t]) => t === 'anzugspind')![0];
    // Rewrite the save as version 20: a suit is { air } and a locker holds suits' air
    const oldFull = (120 * 90) / 720; // O2 per person × 90 s / DAY_SECONDS, as the v20 suit was sized
    data.version = 20;
    delete data.items;
    delete data.storage;
    data.lockers = { [a]: [oldFull * 0.5] };
    data.crew[0].equipment = {};
    data.crew[0].suit = { air: oldFull };
    const back = Ship.fromJSON(data);
    const c = back.crewState!.crew[0];
    expect(wornUids(c.equipment).length).toBe(4);
    const torso = c.equipment['torso.vest']!;
    expect(back.crewState!.items[torso].air).toBeCloseTo(EVA_O2, 6);
    expect(back.crewState!.storage[a].length).toBe(EVA_SET.length);
    const stored = back.crewState!.storage[a].map((u) => back.crewState!.items[u].def).sort();
    expect(stored).toEqual([...EVA_SET].sort());
    const storedTorso = back.crewState!.storage[a].find((u) => back.crewState!.items[u].def === 'eva_torso')!;
    expect(back.crewState!.items[storedTorso].air).toBeCloseTo(EVA_O2 * 0.5, 6);
  });
});

describe('a vacuum job with an everyday jacket (plan §10, check 7)', () => {
  it('the jacket is held in the storage, the EVA set goes on, and after the air returns the jacket goes back on', () => {
    ITEMS.test_jacket = jacket;
    try {
      const { ship, sim } = setup();
      lockersPowered(ship, sim);
      const c = sim.crew[0];
      const jUid = spawnItem(sim, 'test_jacket');
      equip(c.equipment, jacket, jUid);
      const room = ship.roomAt(c.cell)!;
      let heldSeen = false;
      let wearingSet = false;
      let jacketBack = false;
      for (let n = 0; n < 4000 && !jacketBack; n++) {
        // In vacuum until the EVA set is on, then the room is pressurised again
        sim.o2[room.anchor] = wearingSet ? 101 * room.cells.length : 0;
        sim.co2[room.anchor] = 0;
        stepSim(ship, sim, DT);
        if (Object.values(sim.storage).some((list) => list.some((u) => sim.items[u]?.heldFor === c.id))) heldSeen = true;
        const torso = c.equipment['torso.vest'];
        if (torso !== undefined && sim.items[torso].def === 'eva_torso') wearingSet = true;
        if (wearingSet && c.equipment['torso.vest'] === jUid) jacketBack = true;
      }
      expect(heldSeen).toBe(true);
      expect(wearingSet).toBe(true);
      expect(jacketBack).toBe(true);
    } finally {
      delete ITEMS.test_jacket;
    }
  });
});

describe('gear recovery from a corpse (plan §4.9)', () => {
  it('a recover job takes the EVA set off the corpse and stocks it in the storage', () => {
    const { ship, sim } = setup();
    lockersPowered(ship, sim);
    const locker = [...ship.machines].find(([, t]) => t === 'anzugspind')![0];
    // The example locker starts full (2 sets of 4): free four slots so the recovered set fits
    for (const u of sim.storage[locker].splice(4)) deleteItems(sim, [u]);
    const before = sim.storage[locker].length;
    const uids = EVA_SET.map((def) => spawnItem(sim, def));
    const equipment = Object.fromEntries(EVA_SET.flatMap((def, i) => ITEMS[def].covers.map((s) => [`${s}.vest`, uids[i]]))) as Record<string, number>;
    const cell = sim.crew[1].cell;
    sim.corpses.push({ id: 77, name: 'Test', cell, age: 0, equipment: equipment as never });
    for (let n = 0; n < 2000 && (sim.corpses.find((k) => k.id === 77)?.equipment ? Object.keys(sim.corpses.find((k) => k.id === 77)!.equipment!).length : 0) > 0; n++) {
      stepSim(ship, sim, DT);
    }
    for (let n = 0; n < 2000 && sim.jobs.some((j) => j.corpse === 77); n++) stepSim(ship, sim, DT);
    expect(sim.storage[locker].length).toBe(before + EVA_SET.length);
    expect(uids.every((u) => sim.items[u] !== undefined)).toBe(true);
  });
});

describe('the wearing helper', () => {
  it('a set put on has four pieces worn', () => {
    const { sim } = setup();
    expect(wearEva(sim, sim.crew[0], EVA_O2).length).toBe(4);
    expect(wornUids(sim.crew[0].equipment).length).toBe(4);
  });
});
