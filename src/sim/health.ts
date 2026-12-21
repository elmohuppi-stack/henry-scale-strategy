// Machine health (SM6 phase 3): how much a machine can do at its condition (0..1).
// Kept apart from condition.ts so that air.ts can use it without an import cycle.

import { BROKEN_AT, DEGRADE_AT } from './constants';

/** Share of a machine's output at condition `c`: full above DEGRADE_AT, nothing at or below BROKEN_AT. */
export function outputFactor(c: number): number {
  if (c >= DEGRADE_AT) return 1;
  if (c <= BROKEN_AT) return 0;
  return (c - BROKEN_AT) / (DEGRADE_AT - BROKEN_AT);
}
