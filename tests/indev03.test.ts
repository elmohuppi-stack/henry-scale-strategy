import { describe, expect, it } from 'vitest';
import { cellKey, edgeKey } from '../src/sim/grid';
import { MACHINES, machineCells } from '../src/sim/machines';
import { Ship, type ShipData } from '../src/sim/ship';
import { breachRandom, createSim, DT, type SimState, stepSim, syncSim } from '../src/sim/world';

const K = (c: number, r: number) => cellKey(c, r);

/** Ein Streifen aus Boden, Kabeln und Rohren über alle Felder. Keine Wände. */
function patch(cols = 60, rows = 5): Ship {
  const s = new Ship();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c <= cols; c++) {
      s.setFloor(c, r, true);
      s.setCable(K(c, r), true);
      s.setPipe(K(c, r), true);
    }
  }
  return s;
}

function run(ship: Ship, sim: SimState, n: number) {
  let rep = stepSim(ship, sim, DT);
  for (let i = 1; i < n; i++) rep = stepSim(ship, sim, DT);
  return rep;
}

describe('M2: drehen und Zustände', () => {
  it('Drehen ändert die Blickrichtung, aber nicht die Fläche', () => {
    const s = patch();
    expect(s.placeMachine(K(30, 2), 'triebwerk')).toBe(true);
    const m = s.machineAt(K(30, 2))!;
    const cellsBefore = [...m.cells].sort();
    expect(s.setFacing(m.anchor, 1)).toBe(true);
    expect(s.setFacing(m.anchor, 7)).toBe(false); // 7 mod 6 = 1, schon gesetzt
    expect(s.setFacing(m.anchor, 6)).toBe(true); // 6 mod 6 = 0
    expect(s.machineAt(K(30, 2))!.facing).toBe(0);
    expect([...s.machineAt(K(30, 2))!.cells].sort()).toEqual(cellsBefore);
  });

  it('jeder Maschinentyp hat eine Fläche mit Anker und passt auf Boden', () => {
    for (const type of Object.keys(MACHINES)) {
      const cells = machineCells(type, K(30, 2));
      expect(cells, type).toContain(K(30, 2));
      expect(cells.length, type).toBeGreaterThanOrEqual(1);
      expect(cells.length, type).toBeLessThanOrEqual(40);
    }
  });

  it('Zustand und Blickrichtung bleiben im Format v3 erhalten', () => {
    const s = patch();
    s.placeMachine(K(30, 2), 'reaktor');
    s.setState(K(30, 2), 'aus');
    s.setFacing(K(30, 2), 2);
    const data = JSON.parse(JSON.stringify(s.toJSON())) as ShipData;
    expect(data.version).toBe(3);
    const back = Ship.fromJSON(data);
    expect(back.machineAt(K(30, 2))!.state).toBe('aus');
    expect(back.machineAt(K(30, 2))!.facing).toBe(2);
    expect(back.cables.size).toBe(s.cables.size);
  });

  it('Speicherdateien in Version 2 laden weiter', () => {
    const floor: string[] = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) floor.push(K(c, r));
    const v2 = {
      format: 'raumschiff-dreieck', version: 2,
      floor,
      walls: [], doors: [], machines: [[K(3, 1), 'koje']],
    } as unknown as ShipData;
    const s = Ship.fromJSON(v2);
    expect(s.machineAt(K(3, 1))!.type).toBe('koje');
    expect(s.machineAt(K(3, 1))!.state).toBe(MACHINES.koje.defState);
    expect(s.cables.size).toBe(0);
  });
});

describe('M3: Energie', () => {
  function reactorSetup(withCooler: boolean): Ship {
    const s = patch();
    expect(s.placeMachine(K(10, 2), 'reaktor')).toBe(true);
    if (withCooler) expect(s.placeMachine(K(27, 2), 'kuehler')).toBe(true);
    expect(s.placeMachine(K(40, 2), 'konsole')).toBe(true);
    return s;
  }

  it('Reaktor mit Kühlung versorgt die Verbraucher', () => {
    const s = reactorSetup(true);
    const sim = createSim(s);
    const rep = run(s, sim, 5);
    expect(rep.supplyMW).toBeGreaterThan(0);
    expect(rep.powered.has(K(40, 2))).toBe(true);
    expect(rep.unpowered.size).toBe(0);
  });

  it('Reaktor ohne Kühlung im Raum liefert keinen Strom', () => {
    const s = reactorSetup(false);
    const sim = createSim(s);
    const rep = run(s, sim, 5);
    expect(rep.supplyMW).toBe(0);
    expect(rep.unpowered.has(K(40, 2))).toBe(true);
    expect(rep.warnings.some((w) => w.includes('Kühlschleife'))).toBe(true);
  });

  it('durchtrennte Leitung: die Räume dahinter fallen aus', () => {
    const s = reactorSetup(true);
    for (let r = 0; r < 5; r++) s.setCable(K(30, r), false);
    const sim = createSim(s);
    const rep = run(s, sim, 5);
    expect(rep.unpowered.has(K(40, 2))).toBe(true);
    expect(rep.powered.has(K(40, 2))).toBe(false);
    // Nach dem Flicken ist der Stromkreis wieder geschlossen
    for (let r = 0; r < 5; r++) s.setCable(K(30, r), true);
    const rep2 = run(s, sim, 5);
    expect(rep2.powered.has(K(40, 2))).toBe(true);
  });

  it('bei Mangel wird zuerst die Maschine mit der höchsten Prioritätszahl abgeschaltet', () => {
    const s = patch();
    expect(s.placeMachine(K(10, 2), 'reaktor')).toBe(true);
    expect(s.placeMachine(K(18, 2), 'kuehler')).toBe(true);
    // Vier Triebwerke (je 35 MW aktiv) machen den Bedarf größer als 120 MW.
    for (const c of [3, 46, 52]) expect(s.placeMachine(K(c, 2), 'triebwerk')).toBe(true);
    for (const c of [3, 46, 52]) s.setState(K(c, 2), 'aktiv');
    expect(s.placeMachine(K(33, 2), 'labor')).toBe(true);
    s.setState(K(33, 2), 'aktiv');
    expect(s.placeMachine(K(24, 2), 'konsole')).toBe(true);
    s.setState(K(24, 2), 'aktiv');
    const rep = run(s, createSim(s), 3);
    expect(rep.demandMW).toBeLessThanOrEqual(120 + 1e-6);
    expect(rep.unpowered.has(K(33, 2))).toBe(true); // Labor (Priorität 4) fällt zuerst aus
    expect(rep.powered.has(K(24, 2))).toBe(true); // Konsole (Priorität 2) bleibt
  });

  it('ein Akku überbrückt den Mangel, bis er leer ist', () => {
    const s = patch();
    expect(s.placeMachine(K(40, 2), 'konsole')).toBe(true);
    s.setState(K(40, 2), 'aktiv');
    expect(s.placeMachine(K(20, 2), 'batterie')).toBe(true);
    const sim = createSim(s);
    sim.charge[K(20, 2)] = 200;
    expect(run(s, sim, 1).powered.has(K(40, 2))).toBe(true);
    // Konsole aktiv: 16 MW über 25 s bei 0,1 s Takt. Danach ist der Akku leer.
    const rep = run(s, sim, 260);
    expect(rep.unpowered.has(K(40, 2))).toBe(true);
    expect(sim.charge[K(20, 2)]).toBeLessThan(1e-6);
  });
});

describe('M4: Luft, Wasser, Nahrung', () => {
  it('Algen mit Strom bringen Sauerstoff, ohne Algen sinkt die Luft', () => {
    const none = patch();
    const simNone = createSim(none);
    for (const k of Object.keys(simNone.air)) simNone.air[k] = 50;
    run(none, simNone, 600); // ein Tag
    const avgNone = Object.values(simNone.air).reduce((a, b) => a + b, 0) / Object.keys(simNone.air).length;

    const some = patch();
    expect(some.placeMachine(K(10, 2), 'reaktor')).toBe(true);
    expect(some.placeMachine(K(27, 2), 'kuehler')).toBe(true);
    expect(some.placeMachine(K(40, 2), 'algentank')).toBe(true);
    expect(some.placeMachine(K(52, 2), 'algentank')).toBe(true);
    const simSome = createSim(some);
    for (const k of Object.keys(simSome.air)) simSome.air[k] = 50;
    run(some, simSome, 600);
    const avgSome = Object.values(simSome.air).reduce((a, b) => a + b, 0) / Object.keys(simSome.air).length;

    expect(avgNone).toBeLessThan(50);
    expect(avgSome).toBeGreaterThan(50);
  });

  it('Wasser-Recycling spart Wasser', () => {
    const scenario = (withRecycler: boolean) => {
      const s = patch();
      expect(s.placeMachine(K(10, 2), 'reaktor')).toBe(true);
      expect(s.placeMachine(K(27, 2), 'kuehler')).toBe(true);
      if (withRecycler) {
        expect(s.placeMachine(K(45, 2), 'aufbereiter')).toBe(true);
        s.setState(K(45, 2), 'aktiv');
      }
      const sim = createSim(s);
      run(s, sim, 600);
      return sim.water;
    };
    expect(scenario(true)).toBeGreaterThan(scenario(false));
  });

  it('eine Tür schließt bei großem Druckunterschied', () => {
    const s = patch(20, 5);
    for (let r = 0; r < 5; r++) {
      if (r === 2) continue;
      // Wand zwischen Spalte 10 und 11
      s.setWall(edgeKey(10, r, 1), true);
    }
    s.setDoor(edgeKey(10, 2, 1), true);
    const sim = createSim(s);
    for (const k of Object.keys(sim.air)) {
      const [c] = k.split(',').map(Number);
      sim.air[k] = c <= 10 ? 100 : 0;
    }
    const rep = stepSim(s, sim, DT);
    expect(rep.closedDoors).toBeGreaterThan(0);
    expect(sim.air[K(11, 2)]).toBeLessThan(1);
  });

  it('ein Leck senkt die Luft im Schiff', () => {
    const base = patch(20, 5);
    // Ohne Algen, Start bei 100 %: nur Verbrauch
    const a = createSim(base);
    run(base, a, 300);
    const avgA = Object.values(a.air).reduce((x, y) => x + y, 0) / Object.keys(a.air).length;

    const leak = patch(20, 5);
    const b = createSim(leak);
    const edge = breachRandom(leak, b, () => 0);
    expect(edge).not.toBeNull();
    run(leak, b, 300);
    syncSim(leak, b);
    const avgB = Object.values(b.air).reduce((x, y) => x + y, 0) / Object.keys(b.air).length;
    expect(avgB).toBeLessThan(avgA);
  });
});
