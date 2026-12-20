# 04 · Implementation plan

**Guideline: a ship that works as a system first.** Everything outside the hull comes afterwards.

## Technology

**Now: browser** with **TypeScript + Vite**. Drawing is first done with **Canvas 2D**, as in the mockup. If performance is not enough, we switch to **PixiJS** (WebGL).
- Runs immediately in the browser, no installation. Easy to share.
- The mockup is already Canvas code and can serve as the starting point.
- Tests with **Vitest**.

**Later: switch to Godot 4** is possible. To keep it from becoming a fresh start:
1. **Simulation separate from presentation.** The simulation (`sim/`) is pure TypeScript, without DOM, Canvas or browser APIs. It runs in fixed ticks (e.g. 10 per second). The presentation only reads the state.
2. **Data instead of code.** Systems, machines, consumption values and events are stored in **JSON files**. Godot can take them over directly.
3. **Save games as JSON.** A ship built in the browser can be loaded in Godot.
4. **Tests for the simulation.** When porting to GDScript, the same test cases run as a comparison.

The switch requires rewriting presentation and UI. The simulation is translated, not reinvented. A good time to decide is after M6.

## Folder structure
```
src/
  sim/        Simulation: grid, rooms, networks, crew, resources (no DOM!)
  view/       Presentation: draw triangles, overlays, camera
  ui/         Info boxes, build bar, resource bar
data/         Systems, machines, events (JSON)
tests/        Vitest tests for sim/
docs/         Review, vision, design, plan
mockups/      Visual drafts
```

## Status

| Version | Content | Status |
|---|---|---|
| Indev 0.1 | M0 and M1: grid, floor, walls, doors, saving | ✅ |
| Indev 0.2 | M2 part 1: area tool, machines with room types, save format v2 | ✅ |
| Indev 0.3 | M2 rest (rotation, cooling loop, sizes checked), M3 complete, M4 complete without crew | ✅ |
| Indev 0.4 | open: remaining points from M3 and M4 (see below) | planned |
| M5 | Crew | not yet designed (team ideas pending) |

**Deviation from the plan:** Originally M3 was meant to be finished only in 0.4. In 0.3, M3 and M4 were implemented in one go because the tests were green. What exactly is in 0.3 is described in the change log in [README.md](../README.md).

**Open remaining points** (for Indev 0.4):
- M2: The machine facing is only a display; the footprint stays the same. A real effect (e.g. connection side for pipes) is missing.
- M3: Cable repair and ring circuits are missing. The reason for a failure (no power, cooling missing) only appears as text in the info panel and status bar, not in the overlay.
- M4: Biomass and wastewater are missing. Vents are missing; a hull breach can only be simulated with leaks, not repaired. Ice chunks within reach are missing; only the starting supply exists. The countdown to water shortage appears in the info panel, not as an overlay.
- Numbers (output, consumption, air production) are placeholders and need to be balanced.
- Interface: the top bar wraps onto four lines and hides the ship on narrow windows.

## Milestones

Each milestone ends with something you can **play or show**.

### M0 · Project & triangle grid (approx. 1–2 weeks)
- Set up Vite + TypeScript + Vitest.
- Triangle math: cell ↔ pixel, neighbors, edges, lattice points, point-in-triangle. With tests.
- Draw the grid, zoom and pan the camera, highlight the cell under the mouse.
- ✅ *Done when* you can zoom over an empty grid and the cell under the mouse is correct.

### M1 · Build: floor, walls, doors (approx. 2 weeks)
- Place and remove floor cells, also by dragging an area, e.g. as a trapezoid between grid lines.
- Place walls and doors on edges. The hull forms automatically.
- Save and load as JSON.
- ✅ *Done when* you can rebuild the ship from the mockup (without furniture) and save it.

### M2 · Rooms & machines (approx. 2 weeks)
- Detect rooms automatically (flood fill up to the walls).
- Place machines as groups of triangles and rotate them (6 directions). The room type comes from the contents.
- Info box when a room is clicked.
- ✅ *Done when* all 12 room types can be built and are detected correctly.

### M3 · Energy (approx. 2 weeks)
- Cable network, reactor, battery, base and active load, states Off / Standby / Active.
- Priorities and brownout when power is short. Energy overlay.
- ✅ *Done when* a severed cable switches off the rooms behind it and the overlay shows why.

### M4 · Life support & atmosphere (approx. 3 weeks)
- Resources water, O₂, food, biomass, wastewater. The cycle of 4 parts.
- Ice placeholder: starting supply in the hangar and occasionally an ice chunk within reach.
- Air value per room, O₂ pipes, vents, doors and bulkheads, hull breach.
- O₂ and water overlay.
- ✅ *Done when* you can see the countdown to water shortage without ice resupply and a hull breach vents a room.

### M5 · Crew (approx. 3–4 weeks)
- Crew members with pathfinding (A* on triangles, smoothed), needs and skills.
- Orders: build, carry, repair, operate, relocate machines. Priorities per person.
- ✅ *Done when* the crew independently rebuilds a relocated algae tank and eats and sleeps in between.

### M6 · Playable ship (approx. 2–3 weeks)
- Events in the ship: hull breach, cable damage, reactor fluctuation, algae die-off, clogged filter, fire.
- Ship log, warnings, graphics at mockup level.
- Sandbox: survive 30 days.
- ✅ *Done when* a stranger plays for 30 minutes and understands why something failed.

### Afterwards
- Decision: stay in the browser or switch to Godot.
- Interactive star system, mine asteroids and comets, game goal.
- Enemies (weapons), research tree (lab), injuries and diseases (sickbay).
- Heat network, enlarge the ship.

> The time estimates are rough, for one person in their spare time. Better to finish milestones than to start all of them at once.

## Team roles (proposal)
- **Design:** numbers, cycle, events, balancing. Maintains `docs/03-game-design.md` and `data/`.
- **Programming:** simulation and presentation.
- **Graphics:** floor plates, walls, machines, backgrounds.
- **Everyone:** play regularly and write down what feels bad.

## Risks and countermeasures
| Risk | Countermeasure |
|---|---|
| Too much at once | Ship first, everything outside the hull only after M6 |
| Triangle paths look zigzag | Smooth paths (M5), test early with the mockup |
| Simulation becomes incomprehensible | Overlays from M3, every warning explains its cause |
| Crew AI becomes complicated | Simple order list and priorities, no "clever" AI |
| Later Godot switch becomes expensive | `sim/` without browser dependencies, data and save games as JSON |
| Browser performance with large ships | Pre-render static layers (as in the mockup), PixiJS if needed |

## First tasks (Sprint 1)
1. Create the project with Vite + TypeScript + Vitest, folder structure as above.
2. Triangle math in `src/sim/grid.ts` with tests (neighbors, edges, lattice points, point → cell).
3. Draw the grid on a canvas, camera with zoom and pan.
4. Highlight the cell under the mouse.
5. Place and remove floor cells with the mouse.
