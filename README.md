# Spaceship game on a square grid (working title open)

A build-and-survival game seen from above. You build a spaceship out of **square cells, each split into four triangular floor cells**, distribute energy, keep the life-support cycle running, and let your crew operate the ship. The style is inspired by *RimWorld* and *Prison Architect*: straight walls at 0°, 45°, 90° and 135° and a semi-realistic space background.

![Mockup](mockups/ship-topdown.png)

> The mockup PNG still contains German text; the translated HTML version is [mockups/ship-topdown.html](mockups/ship-topdown.html).

## Core ideas
- **Square grid:** Each square is split into four right isosceles triangles by its diagonals. One triangle is one floor cell; a square is the unit for sprites and machines. All walls are straight lines at 0°, 45°, 90° or 135°.
- **System = machine in a room.** Bridge, sensors, reactor, engine room, quarters, sickbay, lab and weapons are added, plus four parts of life support.
- **Systems can be moved:** The crew dismantles, carries and reassembles them, as long as everything stays connected to the ship (power, air, paths).
- **Energy:** Base load for everything, extra load when in use, priorities when power is short.
- **Life support as a cycle:** Ice → water → algae (O₂) and food → crew → recycling → back. Recycling does not recover everything, so ice must keep coming in regularly.
- **Air:** Pipes bring O₂ to vents, every room has an air value, bulkheads close when the hull is breached.
- **Control the crew indirectly:** through orders and priorities.

## Ship first
The first phase is **only about the ship**. Star system, asteroid mining, enemies, research and a game goal come once the ship works well as a system. Until then, ice comes from a simple placeholder: a starting supply and occasional ice chunks within reach.

## Status
**Indev 0.3:** Build the ship (floor, walls, doors, rooms), machines with rotation and state (Off, Standby, Active), cables and pipes. Simulation with a power grid (reactor with cooling loop, battery, shutdown by priority), oxygen via algae tanks, air with bulkheads and leaks, water and food. No crew yet, no sickbay, no events.

The numbers (output, consumption, air production) are placeholders for trying things out.

### Change log
- **Indev 0.3:** Rotate machines (`R`, only the facing changes) and switch them (`E`). Cables (`K`) and pipes (`L`). Simulation with start/pause (`P`), speed (`T`), views Normal/Power/Air (`V`), create leaks (`X`) and seal them (`C`). The reactor needs a cooling loop in its room. Shutdown by priority, battery, oxygen, bulkheads, water and food cycle. The example ship has cables and pipes. Save format v4 (square grid); older save files (triangle grid) are not loaded and the example ship is used instead. 39 tests.
- **Indev 0.2:** Area tool (`B`), machines with room types, save format v2.
- **Indev 0.1:** Grid, floor, walls, doors, saving as JSON.

Open items are listed under "Status" in [docs/04-implementation-plan.md](docs/04-implementation-plan.md).

## Getting started
```bash
npm install
npm run dev      # development server, then open http://localhost:5173
npm test         # tests for grid, ship model, machines and simulation
npm run build    # type check and production build
```

## Documents
| File | Contents |
|---|---|
| [docs/01-review.md](docs/01-review.md) | Review of the ideas and **decisions made** |
| [docs/02-vision.md](docs/02-vision.md) | Vision, pillars, look, references |
| [docs/03-game-design.md](docs/03-game-design.md) | Triangle grid, rooms, energy, cycle, air, crew, controls |
| [docs/04-implementation-plan.md](docs/04-implementation-plan.md) | Technology (browser, later Godot), milestones M0–M6, first tasks |

## Viewing the mockup (concept stage)
Open `mockups/ship-topdown.html` in a browser; no installation is needed.

- **Scroll wheel:** zoom · **Drag:** pan · **Click on a room:** info
- At the bottom: **Power** and **Oxygen** overlays, speed

The mockup is not a simulation; the values are examples.

## Technology
- **Now:** Browser with TypeScript, Vite and Canvas 2D (PixiJS if needed), tests with Vitest.
- **Later:** A switch to Godot 4 is possible. That is why the simulation stays free of browser code, and data and save games are stored as JSON.

## Next steps
See [Sprint 1](docs/04-implementation-plan.md#first-tasks-sprint-1): set up the project, triangle math with tests, grid with camera, place floor cells.
