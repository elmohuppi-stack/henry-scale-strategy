// Test helper: the example ship, built once per test file and then copied. Building it (rooms, cable and pipe
// routing) takes seconds; a copy takes about a millisecond. Tests of the building itself use src/sim/defaultShip.
import { createDefaultShip as build } from '../../src/sim/defaultShip';
import { Ship } from '../../src/sim/ship';

let template: Ship | null = null;

/** A fresh copy of the example ship. Sets and maps are copied in the same order, so runs are identical. */
export function createDefaultShip(): Ship {
  template ??= build();
  const copy = new Ship();
  for (const [key, value] of Object.entries(template)) {
    // structuredClone keeps the order of sets and maps, and copies the cached rooms too
    (copy as unknown as Record<string, unknown>)[key] = structuredClone(value);
  }
  return copy;
}
