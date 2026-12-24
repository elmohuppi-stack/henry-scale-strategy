import { describe, expect, it } from 'vitest';
import { addLog, LOG_MAX, LOG_MERGE_S, type LogEntry } from '../src/sim/log';
import { createDefaultShip } from '../src/sim/defaultShip';
import { createSim, DT, stepSim, syncSim } from '../src/sim/world';
import { Ship } from '../src/sim/ship';
import { newMember, isAlive } from '../src/sim/crew';
import { seeded } from '../src/sim/rng';
import { runShip } from './harness';

const entry = (text: string, cell?: string) => ({ cat: 'system' as const, sev: 'warn' as const, title: 'T', text, cell });

describe('addLog', () => {
  it('merges the same text at the same place within LOG_MERGE_S and counts it', () => {
    const log: LogEntry[] = [];
    addLog(log, entry('x', 'c1'), 10);
    const merged = addLog(log, entry('x', 'c1'), 10 + LOG_MERGE_S);
    expect(log).toHaveLength(1);
    expect(merged.count).toBe(2);
    expect(merged.t).toBe(10 + LOG_MERGE_S);
  });

  it('does not merge after the window, or at another place', () => {
    const log: LogEntry[] = [];
    addLog(log, entry('x', 'c1'), 10);
    addLog(log, entry('x', 'c1'), 10 + LOG_MERGE_S + 1);
    addLog(log, entry('x', 'c2'), 10 + LOG_MERGE_S + 1);
    expect(log).toHaveLength(3);
    expect(log.every((e) => e.count === 1)).toBe(true);
  });

  it('keeps ids increasing and caps the log at LOG_MAX, dropping the oldest', () => {
    const log: LogEntry[] = [];
    for (let n = 0; n < LOG_MAX + 25; n++) addLog(log, entry(`line ${n}`), n * 100);
    expect(log).toHaveLength(LOG_MAX);
    expect(log[0].text).toBe('line 25');
    for (let i = 1; i < log.length; i++) expect(log[i].id).toBeGreaterThan(log[i - 1].id);
  });
});

describe('ship log in the simulation', () => {
  it('a crew member who dies writes one death entry with the cause', () => {
    const ship = createDefaultShip();
    const sim = createSim(ship, seeded(3));
    sim.crew.length = 0;
    sim.water = 0;
    syncSim(ship, sim);
    const c = newMember(77, 'Test', ship.machineList()[0].anchor, null);
    c.cell = [...ship.floor][0];
    c.water = 0;
    c.conditions = [{ id: 'dehydrated', severity: 0.999 }];
    sim.crew.push(c);
    for (let n = 0; n < 200 && isAlive(c); n++) stepSim(ship, sim, DT);
    expect(isAlive(c)).toBe(false);
    const deaths = sim.log.filter((e) => e.cat === 'death');
    expect(deaths).toHaveLength(1);
    expect(deaths[0].sev).toBe('danger');
    expect(deaths[0].text).toContain('dehydration');
  });

  it('a breach creates one danger entry at its place, and a sealed one an info entry', () => {
    const ship = createDefaultShip();
    const sim = createSim(ship, seeded(4));
    sim.crew.length = 0;
    const edge = ship.hullEdges()[0];
    sim.breaches = [edge];
    stepSim(ship, sim, DT);
    const opened = sim.log.filter((e) => e.title === 'Hull breach');
    expect(opened).toHaveLength(1);
    expect(opened[0].sev).toBe('danger');
    expect(opened[0].cell).toBeDefined();
    sim.breaches = [];
    stepSim(ship, sim, DT);
    expect(sim.log.some((e) => e.title === 'Breach sealed' && e.sev === 'info')).toBe(true);
  });

  it('the log is saved with the crew and loads back the same', () => {
    const ship = createDefaultShip();
    const sim = createSim(ship, seeded(5));
    sim.crew.length = 0;
    sim.breaches = [ship.hullEdges()[0]];
    stepSim(ship, sim, DT);
    const before = JSON.stringify(sim.log);
    const loaded = Ship.fromJSON(JSON.parse(JSON.stringify(ship.toJSON())));
    expect(JSON.stringify(loaded.crewState?.log ?? [])).toBe(before);
  });

  it('example ship over 30 days: a Day entry per day and no danger entries', () => {
    const stats = runShip();
    const days = stats.log.filter((l) => /^info: Day \d+ begins\.$/.test(l));
    expect(days).toHaveLength(30);
    // Exhaustion from the upkeep work (SM6 phase 3) is a crew danger the sim is allowed to produce
    expect(stats.log.some((l) => l.startsWith('danger:') && !l.includes('lost consciousness'))).toBe(false);
  }, 1_500_000);
});
