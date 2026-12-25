# Square grid as the simulation unit (plan)

Status: draft, not started in code. Branch `square-tiles` from `origin/main` (516c836).

## Current state
- A triangle is the simulation unit: `Cell = [i, j, d]` (grid.ts). Squares are four triangles.
- Air, rooms, floor, machines' footprints, paths, crew positions, paint tools and the renderer all address triangles.
- Save format is version 4 and triangle-based.

## Target
- The square is the unit: 1 m per side, area 1 m². A crew member occupies one square. Beds are 1 × 2 squares.
- A triangle is a quarter-size sub-tile (0.25 m²), used only where a square needs a corner, diagonal or edge detail.
- Rooms, air, machines and paths work on squares by default.

## Proposed model (to confirm)
1. `Cell` becomes `[i, j]` (a square). Triangle sub-tiles keep the `[i, j, d]` form, used for walls and diagonal detail.
2. Walls stay on the square edges. Diagonal walls are drawn by sub-tiles.
3. Machines cover whole squares. Beds are two squares.
4. Save format bumps to version 5. Version 4 saves are not loaded, the same as the last change.

## Steps
1. grid.ts: square API with sub-tile helpers (no behaviour change yet, tests kept).
2. ship.ts and defaultShip.ts: rooms and air per square. DONE: rooms are flood-filled over squares (walls and doors on square sides only); air stays keyed by room, and tests pass. Diagonal walls and doors no longer split a room yet, which step 4 must handle.
3. machines.ts, jobs.ts, path.ts, crew.ts: square positions and footprints; beds 1×2. PARTLY DONE: the med bed is 1×2. OPEN: the bunk (koje) stays one square, because as a 1×2 bunk the rescue and locker tests (rescue, equipment_flow, gaps) fail on the default ship. The cause is not yet found, so the bunk needs its own step. Path and crew positions still use triangles.
4. shapes.ts and main.ts: paint tools on squares, sub-tiles for diagonals.
5. renderer.ts and floorImage.ts: draw squares, sub-tiles for detail.
6. Save format v5 and the tests (39 currently pass on triangles; port them one by one).

## Decisions (approved)
- Walls sit on square sides. Diagonal walls are drawn through the triangle sub-tiles inside a square.
- Save format moves to version 5. Version 4 saves are refused with a message that they are too old.
