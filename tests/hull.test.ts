// Hull plating is removed (triangle-tiles §7 decision): the wall tiles are the hull. The plating tests were
// retired with it. What remains here: an old save is refused.
import { describe, expect, it } from 'vitest';
import { cellKey } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';

describe('saving the hull', () => {
  it('an older save (version 11, no hull) is refused', () => {
    const s = new Ship();
    s.setFloor(cellKey(0, 0, 0), true);
    const data = JSON.parse(JSON.stringify(s.toJSON()));
    delete data.hull;
    data.version = 11;
    expect(() => Ship.fromJSON(data)).toThrow();
  });
});
