import { describe, expect, it } from 'vitest';
import { createDefaultShip } from '../src/sim/defaultShip';
import { createSim } from '../src/sim/world';
import type { Report } from '../src/sim/world';
import { explain } from '../src/sim/explain';
import { seeded } from '../src/sim/rng';

describe('explain', () => {
  it('an algae tank with no water and no ice melter running gives three lines', () => {
    const ship = createDefaultShip();
    const sim = createSim(ship, seeded(1));
    sim.water = 0;
    sim.ice = 0;
    for (const m of ship.machineList()) if (m.type === 'schmelzer') ship.setState(m.anchor, 'aus');
    const algae = ship.machineList().find((m) => m.type === 'algentank')!;
    const rep = {
      issues: new Map([[algae.anchor, { level: 'fail', text: 'Algae tank: missing water: the algae stop.' }]]),
      powered: new Set<string>(),
      unpowered: new Set<string>(),
      supplyMW: 0,
      demandMW: 0,
    } as unknown as Report;
    expect(explain(ship, sim, rep, algae.anchor)).toEqual([
      'Algae tank: missing water: the algae stop.',
      'Drinking water is 0 L.',
      'No ice melter is running.',
    ]);
  });

  it('an unpowered machine gives the power reason', () => {
    const ship = createDefaultShip();
    const sim = createSim(ship, seeded(1));
    const m = ship.machineList().find((x) => x.type === 'sensor')!;
    const rep = {
      issues: new Map(),
      powered: new Set<string>(),
      unpowered: new Set([m.anchor]),
      supplyMW: 100,
      demandMW: 120,
    } as unknown as Report;
    expect(explain(ship, sim, rep, m.anchor)[0]).toBe('Power: supply 100 MW, demand 120 MW.');
  });
});
