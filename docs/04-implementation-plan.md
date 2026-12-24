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
| Indev 0.4 | remaining points from M3 and M4, brush shapes, problem view | ✅ implemented, balance to be checked in play |
| M5 | Crew, in three phases (M5a, M5b, M5c): see [05-crew-plan.md](05-crew-plan.md) | M5a, M5b and M5c done (equipment and psychological traits not built; see [05-crew-plan.md](05-crew-plan.md)) |
| M5.5 | Revamps: orders, priorities, planned construction ([milestone 5.5 revamps.md](milestone%205.5%20revamps.md)) | ✅ |
| M5.6 | Visual overhaul ([milestone 5.6 visual overhaul.md](milestone%205.6%20visual%20overhaul.md)) | ✅ |
| Oxygen overhaul | Gas per room, two pipe networks, System Terminal, suffocation and oxygen poisoning ([Oxygen_overhaul_plan.md](Oxygen_overhaul_plan.md)) | ✅ merged into `main` (`54f9d3d`) |
| SM6 | Super plan: [SM6_super_plan.md](SM6_super_plan.md) and [docs/SM6/](SM6/) | phases 0 to 11 built and tested; phase 12 partly done (explain chains, hints, balance measurement); balance tuning and the two playtests still open |

**Deviation from the plan:** Originally M3 was meant to be finished only in 0.4. In 0.3, M3 and M4 were implemented in one go because the tests were green. What exactly is in 0.3 is described in the change log in [README.md](../README.md).

**Done in Indev 0.4:** cable cuts and repair, biomass and wastewater, oxygen outlets fed by pipes from the algae tanks, connectors routed only where machines need them, repairable breaches, ice chunks within reach, a Problems view with reasons in the status bar, the side panels placed below the top bar.

**Oxygen overhaul (merged into `main`, `54f9d3d`):** gas per closed room (O₂ and CO₂), two pipe networks with air pumps, O₂ and CO₂ tanks, four vents, a System Terminal that seals breaches against injection, and suffocation and oxygen poisoning in place of hypoxia. Design and as-built notes: `Oxygen_overhaul_plan.md`.

**M4 complete:** the Water view (`V`) highlights the water-cycle machines (ice melter, recycler, hydroponic bed, algae tank) by state, and the Air view shows oxygen in the pipes and per-room air.

**Ring circuits:** done in SM6 phase 0 (`tests/power.test.ts`). A ring of cables keeps the power on after one cut; a single line does not. The example ship now has bypass rings (SM6 phase 12, `addPowerRings` in `src/sim/defaultShip.ts`): a single cut strands at most 4 machines (it stranded up to 37 before), and 546 of 578 single cuts strand none.

**Still open after 0.4:**
- M2: The machine facing is only a display; the footprint stays the same. A real effect (e.g. connection side for pipes) is missing.
- Repairs take crew time (M5b): cut cables and breaches are queued as jobs, and the Repair tool queues them instead of fixing them at once.
- The grab tool works anywhere in reach. A hangar with an airlock and a grabber arm comes with the crew.
- Air above 100 % (over-pressure) is kept and spreads out; it is not vented.
- Numbers are a first balance pass (30-day run of the example ship in the tests). They still need playtesting.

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
- **Status (SM6 phases 0 to 12):** everything above is built, including the sandbox (survive 30 days, New game dialog, win and loss summary). The "done when" test needs two people who have not played the game: not run yet ([playtest template](SM6/playtest-template.md)). Balance numbers: [balance log](SM6/balance-log.md).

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
