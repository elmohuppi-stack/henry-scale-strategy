# Square grid as the simulation unit (plan)

Status: superseded. The square grid is merged to `main` (PRs #6 and #7). Its wall and door model, edge sets on triangle edges, was replaced on branch `triangle-tiles` by wall tiles, door squares and door groups. See [triangle-tiles-plan.md](triangle-tiles-plan.md) for the current model, and the open items there.

The sections below describe the square-tiles state as it was when this plan was written. They are kept for history and are no longer current.

## Current state
- A square (1 m × 1 m) is the main unit. Each square is split into four triangles (sub-tiles, 0.25 m² each).
- Floors, machines, orders and fire work on whole squares.
- Walls and doors can sit on any triangle edge, including the diagonals inside a square.
- Rooms are sets of triangles: a diagonal wall can split a square between two rooms.
- Crew move square to square. Paths are square-based.
- Save format is version 22. Older saves are refused.

## Target
- The square is the unit: 1 m per side, area 1 m². A crew member occupies one square. Beds are 1 × 2 squares.
- A triangle is a quarter-size sub-tile (0.25 m²), used for diagonal walls and doors, and for rooms that a diagonal wall splits.
- Rooms, air, machines and paths work on squares by default.

## Model
1. Floors and machines are whole squares. A square is either fully built or not.
2. Walls and doors sit on any triangle edge: square sides, and the diagonals inside a square (drawn through the sub-tiles).
3. Rooms are flood-filled over triangles, so a diagonal wall can split a square between two rooms.
4. Save format is version 22 (the plan first said version 5; version 22 was chosen). Older saves are refused.

## Steps
1. **grid.ts: square API with sub-tile helpers.** DONE.
2. **Rooms and air.** DONE: rooms are triangle sets, air is per room, and diagonal walls split rooms.
3. **Machines, jobs, paths and crew.** Machines and beds are done (beds 1 × 2, every bed reachable). Crew move square to square, and paths are square-based. OPEN:
   - Crew cannot yet stand on a triangle, so a crew member in a square split by a diagonal wall can walk across it.
   - Crew get their room from the square's anchor triangle, so they can be in the wrong room inside a split square.
   - Repair jobs are still keyed by cable triangle.
4. **Paint tools and pointer.** Paint tools are done: area shapes and the Regular and Large brushes paint whole squares; cable and pipe lines do too; Mini paints one triangle. Diagonal walls and doors can be placed. OPEN:
   - Pointer picking and hover still find items by triangle centre.
   - Order previews still draw triangles.
   - Diagonal walls have not been checked in the game.
5. **Renderer.** Floors draw their sub-tiles. Crew and corpses sit on square centres. OPEN:
   - Storage markers, selection and outlines still draw at triangle centres.
   - Diagonal walls have not been checked for how they draw.
6. **Save format and tests.** Save format 22 is in, and older saves are refused. The quick suite passes (305 tests). OPEN:
   - Update this plan's status and version notes (this document).
   - Check the other triangle-based checks flagged earlier: the fire HUD count, event distances, fire position, the example ship layout, and `src/sim/world.ts`.

## Decisions
- Walls and doors may sit on square sides and on the diagonals inside a square (approved: diagonal walls are drawn through the triangle sub-tiles).
- Rooms are flood-filled over triangles, so a diagonal wall can split a square between two rooms.
- Save format is version 22. Older saves are refused with an error.
- Open decision: how crew stand inside a split square. Options: (a) crew positions become triangles everywhere, or (b) crew stay on squares except in split squares, where they move between triangles. Not yet chosen.
