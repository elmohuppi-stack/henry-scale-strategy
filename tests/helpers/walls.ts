import { cellKey } from '../../src/sim/grid';
import type { Ship } from '../../src/sim/ship';

/**
 * Closes a strip of cols × rows squares (from square (0, 0)) with a ring of wall squares. Floor is not plated by
 * itself (triangle-tiles), so a test room that should be sealed needs this.
 */
export function wallRing(s: Ship, cols: number, rows: number): void {
  for (let j = -1; j <= rows; j++) {
    for (let i = -1; i <= cols; i++) {
      if (i >= 0 && i < cols && j >= 0 && j < rows) continue;
      for (let d = 0; d < 4; d++) s.setWallTile(cellKey(i, j, d), true);
    }
  }
}
