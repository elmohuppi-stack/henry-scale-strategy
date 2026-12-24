import { describe, expect, it } from 'vitest';
import { createDefaultShip } from '../src/sim/defaultShip';
import { createSim, DT, stepSim, syncSim, type SimState } from '../src/sim/world';
import { seeded } from '../src/sim/rng';
import { sickbayCells } from '../src/sim/crew';
import { injure } from '../src/sim/body';
import type { Ship } from '../src/sim/ship';

function setAir(ship: Ship, sim: SimState, cell: string, kpa: number): void {
  const room = ship.roomAt(cell);
  if (!room) throw new Error('no room at ' + cell);
  sim.o2[room.anchor] = kpa * room.cells.length;
  sim.co2[room.anchor] = 0;
}

function setup() {
  const ship = createDefaultShip();
  const sim = createSim(ship, seeded(21));
  syncSim(ship, sim);
  stepSim(ship, sim, DT); // power first
  return { ship, sim };
}

describe('rescue (SM6 phase 5)', () => {
  it('an unconscious crew member in vacuum gets a rescue job', () => {
    const { ship, sim } = setup();
    const v = sim.crew[1];
    v.state = 'unconscious';
    v.rest = 0.2;
    setAir(ship, sim, v.cell, 0);
    stepSim(ship, sim, DT);
    expect(sim.jobs.some((j) => j.kind === 'rescue' && j.crewId === v.id)).toBe(true);
  });

  it('an unconscious, injured crew member in safe air is carried to the med bed', () => {
    const { ship, sim } = setup();
    const v = sim.crew[1];
    const beds = sickbayCells(ship, sim.powered);
    expect(beds.size).toBeGreaterThan(0);
    v.state = 'unconscious';
    v.rest = 0.2;
    injure(v.body, 'lung_l', 0.5, 'debris');
    let reached = false;
    for (let n = 0; n < 900 && !reached; n++) {
      stepSim(ship, sim, DT);
      if (beds.has(v.cell) && v.carriedBy === null) reached = true;
    }
    expect(reached).toBe(true);
    // The job is done and the person is no longer carried
    expect(sim.jobs.some((j) => j.kind === 'rescue' && j.crewId === v.id)).toBe(false);
    expect(v.carriedBy).toBeNull();
  });

  it('a person put down when the rescuer is unconscious goes back to the first stage', () => {
    const { ship, sim } = setup();
    const v = sim.crew[1];
    const r = sim.crew[0];
    v.state = 'unconscious';
    v.rest = 0.2;
    injure(v.body, 'lung_l', 0.5, 'debris');
    // Run until the rescuer has picked the person up
    let picked = false;
    for (let n = 0; n < 900 && !picked; n++) {
      stepSim(ship, sim, DT);
      picked = v.carriedBy === r.id;
    }
    expect(picked).toBe(true);
    r.state = 'unconscious';
    r.rest = 0.1; // low rest keeps them unconscious (they would wake at once otherwise)
    stepSim(ship, sim, DT);
    expect(v.carriedBy).toBeNull();
    expect(r.carrying).toBeNull();
    const job = sim.jobs.find((j) => j.kind === 'rescue' && j.crewId === v.id);
    expect(job?.stage ?? 0).toBe(0);
  });
});
