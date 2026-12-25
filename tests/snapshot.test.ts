import { describe, expect, it } from 'vitest';
import { createDefaultShip } from '../src/sim/defaultShip';
import { Ship } from '../src/sim/ship';
import { createSim, DT, type SimState, stepSim } from '../src/sim/world';
import { seeded } from '../src/sim/rng';
import { restoreSim, resumeRng, snapshotSim } from '../src/sim/snapshot';

/** A save as it would be written to disk and read back (JSON both ways). */
function roundTrip<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

/** The parts of a run a player can see, for comparing two runs. */
function picture(sim: SimState) {
  return {
    time: sim.time,
    water: sim.water,
    wastewater: sim.wastewater,
    food: sim.food,
    ice: sim.ice,
    o2: sim.o2,
    co2: sim.co2,
    tanks: sim.tanks,
    breaches: [...sim.breaches],
    crew: sim.crew.map((c) => ({ id: c.id, cell: c.cell, state: c.state, action: c.action?.kind ?? null, rest: c.rest, food: c.food, water: c.water })),
    log: sim.log.map((l) => l.text),
    issueOn: sim.issueOn,
    warnSeen: [...sim.warnSeen],
  };
}

describe('the run is saved and resumed (M1)', () => {
  it('a seeded run stepped 2000 steps, saved, restored, then stepped 1000 more is identical to the run that never stopped', () => {
    // The run that never stops
    const shipA = createDefaultShip();
    const simA = createSim(shipA, seeded(7));
    for (let n = 0; n < 2000; n++) stepSim(shipA, simA, DT);

    // The same run, saved to a file and loaded again
    const file = roundTrip({ ship: shipA.toJSON(), sim: snapshotSim(simA) });
    const shipB = Ship.fromJSON(file.ship);
    const simB = createSim(shipB, resumeRng(file.sim, 7));
    restoreSim(shipB, simB, file.sim);

    expect(picture(simB)).toEqual(picture(simA));
    for (let n = 0; n < 1000; n++) {
      stepSim(shipA, simA, DT);
      stepSim(shipB, simB, DT);
    }
    expect(picture(simB)).toEqual(picture(simA));
  }, 300_000);

  it('a snapshot with a generator position resumes the same random sequence', () => {
    const rng = seeded(42);
    for (let n = 0; n < 17; n++) rng();
    const snap = snapshotSim(createSim(createDefaultShip(), rng));
    const resumed = resumeRng(roundTrip(snap), 42);
    expect(resumed()).toBe(rng());
  });

  it('a room the snapshot does not know keeps standard air, and a room that no longer exists is dropped', () => {
    const ship = createDefaultShip();
    const sim = createSim(ship, seeded(3));
    const snap = snapshotSim(sim);
    const someRoom = ship.rooms()[0].anchor;
    delete snap.o2[someRoom];
    snap.o2['no-such-room'] = 99;
    const fresh = createSim(ship, seeded(3));
    const missing = restoreSim(ship, fresh, snap);
    expect(missing).toBe(1);
    expect(fresh.o2[someRoom]).toBeGreaterThan(0);
    expect(fresh.o2['no-such-room']).toBeUndefined();
  });
});
