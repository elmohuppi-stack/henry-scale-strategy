import { describe, expect, it } from 'vitest';
import { createDefaultShip } from '../src/sim/defaultShip';
import { Ship, SHIP_VERSION } from '../src/sim/ship';
import { createSim, DT, stepSim } from '../src/sim/world';
import { seeded } from '../src/sim/rng';
import { makeSaveFile, parseSaveFile, SAVE_FORMAT, SAVE_VERSION, wrapBareShip } from '../src/save/saveFile';
import { restoreSim, resumeRng } from '../src/sim/snapshot';

describe('save files (M1)', () => {
  it('a save file round-trips: meta, ship and run state', () => {
    const ship = createDefaultShip();
    const sim = createSim(ship, seeded(5));
    for (let n = 0; n < 600; n++) stepSim(ship, sim, DT);
    const text = JSON.stringify(makeSaveFile(ship, sim, 'Example ship', 'test', 1000));
    const parsed = parseSaveFile(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const f = parsed.file;
    expect(f.format).toBe(SAVE_FORMAT);
    expect(f.version).toBe(SAVE_VERSION);
    expect(f.meta.day).toBe(1);
    expect(f.meta.shipName).toBe('Example ship');
    expect(f.meta.crewTotal).toBe(9);
    expect(f.sim).not.toBeNull();
    const shipB = Ship.fromJSON(f.ship);
    const simB = createSim(shipB, resumeRng(f.sim, 5));
    restoreSim(shipB, simB, f.sim!);
    expect(simB.time).toBeCloseTo(sim.time, 6);
    expect(simB.water).toBeCloseTo(sim.water, 6);
  });

  it('a save file from a newer game is refused, and a damaged one too', () => {
    expect(parseSaveFile('{ not json')).toEqual({ ok: false, reason: 'damaged' });
    const ship = createDefaultShip();
    const sim = createSim(ship, seeded(5));
    const file = JSON.parse(JSON.stringify(makeSaveFile(ship, sim, 'x', 'test', 1)));
    file.version = SAVE_VERSION + 1;
    expect(parseSaveFile(JSON.stringify(file))).toEqual({ ok: false, reason: 'newer' });
    const newerShip = JSON.parse(JSON.stringify(makeSaveFile(ship, sim, 'x', 'test', 1)));
    newerShip.ship.version = SHIP_VERSION + 1;
    expect(parseSaveFile(JSON.stringify(newerShip))).toEqual({ ok: false, reason: 'newer' });
    const broken = JSON.parse(JSON.stringify(makeSaveFile(ship, sim, 'x', 'test', 1)));
    delete broken.meta;
    expect(parseSaveFile(JSON.stringify(broken))).toEqual({ ok: false, reason: 'damaged' });
  });

  it('a save from before the save file (a bare ship) loads with no run state: the clock restarts at 0', () => {
    const ship = createDefaultShip();
    const bare = JSON.parse(JSON.stringify(ship.toJSON()));
    const parsed = parseSaveFile(JSON.stringify(bare));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.file.sim).toBeNull();
    expect(parsed.file.meta.appVersion).toBe('before the save file');
    const again = wrapBareShip(bare, 'Old game');
    expect(again.ok && again.file.meta.shipName).toBe('Old game');
  });
});
