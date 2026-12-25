# Scale: a spaceship game on a square grid

A build-and-survival game seen from above. You build a spaceship out of **square cells, each split into four triangular floor cells**, distribute energy, keep the life-support cycle running, and let your crew operate the ship. The style is inspired by *RimWorld* and *Prison Architect*: straight walls at 0°, 45°, 90° and 135° and a semi-realistic space background.

![Mockup](mockups/ship-topdown.png)

> The mockup PNG still contains German text; the translated HTML version is [mockups/ship-topdown.html](mockups/ship-topdown.html).

## Core ideas
- **Square grid:** Each square is split into four right isosceles triangles by its diagonals. One triangle is one floor cell; a square is the unit for sprites and machines. All walls are straight lines at 0°, 45°, 90° or 135°.
- **System = machine in a room.** Bridge, sensors, reactor, engine room, quarters, sickbay, lab and weapons are added, plus four parts of life support.
- **Systems can be moved:** The crew dismantles, carries and reassembles them, as long as everything stays connected to the ship (power, air, paths).
- **Energy:** Base load for everything, extra load when in use, priorities when power is short.
- **Life support as a cycle:** Ice → water → algae (O₂) and food → crew → recycling → back. Recycling does not recover everything, so ice must keep coming in regularly.
- **Air:** Pipes bring O₂ to oxygen outlets, every room has an air value, bulkheads close when the hull is breached.
- **Control the crew indirectly:** through orders and priorities.

## Ship first
The first phase is **only about the ship**. Star system, asteroid mining, enemies, research and a game goal come once the ship works well as a system. Until then, ice comes from a simple placeholder: a starting supply and occasional ice chunks within reach.

## Status
**M5 (crew, three phases, done):** Nine crew members live on the ship. They eat, drink, sleep, breathe from their room and walk on their own (doors and machines block the way). Each has a body with parts and a physiology panel. Crew can die and leave corpses. Crew do jobs by priority and skill: build the machines placed with the tool, repair cut cables and breaches, relocate machines with the Relocate tool, and bury or jettison corpses. Contamination from corpses can cause fever, which the sickbay treats. Not built yet: the equipment slot, psychological traits, airlock doors and cycle (one pressure pump jettisons corpses). See [docs/05-crew-plan.md](docs/05-crew-plan.md) and [docs/Crew mechanics.md](docs/Crew%20mechanics.md).

**Indev 0.4:** Brush shapes (lines, rectangles, grids, checkerboards, circles, ellipses, arcs), cut and repairable cables, oxygen outlets fed by pipes, connectors laid only where machines need them, biomass and wastewater in the cycle, repairable hull breaches, ice chunks that drift within reach and have to be grabbed, and a Problems view that explains why a machine does not work. The numbers are balanced against a 30-day run of the example ship in the tests. Playtesting is still open.

**Indev 0.3:** Build the ship (floor, walls, doors, rooms), machines with rotation and state (Off, Standby, Active), cables and pipes. Simulation with a power grid (reactor with cooling loop, battery, shutdown by priority), oxygen via algae tanks, air with bulkheads and leaks, water and food. No crew yet, no sickbay, no events.

The numbers (output, consumption, air production) are placeholders for trying things out.

### Change log
- **SM6 phase 12 (power rings, placeholder numbers):** the example ship's cables get bypass rings, so a single cut strands at most 4 machines (it stranded up to 37). The director now saves for costly events, so fire and the other events occur in normal play. Balance and survival targets are still open: see [docs/SM6/balance-log.md](docs/SM6/balance-log.md).
- **SM6 phases 7 to 12 (placeholder numbers):** Hangar airlock with pump and suit locker, electrolysis and recycling, the event director (meteor, cable, reactor, die-off, filter, fire) with Calm, Normal and Hard, fire with extinguishing, sealed doors and an emergency vent. New game dialog with a 30-day survive goal (win and loss summary) and a free build mode; first-time hints; explanations for every machine problem. Balance measurement in `tests/balance.ts` (`npm run balance`); tuning results in [docs/SM6/balance-log.md](docs/SM6/balance-log.md). Playtests not yet run.
- **M5c (contamination and fever, placeholder numbers):** Corpses release contamination that grows as they decay; it spreads through rooms and open doors and fades slowly. A crew member on contaminated floor may catch fever; immunity lowers the chance by up to 90 %. Fever rises untreated, lowers consciousness, and kills at full severity. A sickbay with a powered med bed treats it, and crew with fever walk there. Genes (metabolic overdrive doubles food, water and oxygen use) and traits (frail, sturdy) are in the model, and prosthetics have a fitting function, but no crew member has any of them yet and nothing in the game gives them. Save format 8 adds jobs, contamination, skills and the job counts; older saves load with defaults. Simplifications: one pressure pump instead of airlock doors, no equipment, no psychological traits.
- **M5b (jobs, placeholder numbers):** Crew do jobs by priority and skill. A machine placed with the Place machine tool is queued as a build job and appears when it is built. Cut cables and breaches are queued as repair jobs. The Relocate tool (key M): click a machine, then a free square; a crew member takes it apart, carries it and sets it up there, and waits with it in hand if the spot is blocked. Corpses go into the sarcophagus (bury) or the pressure pump (jettison) when those have power; without power the corpse waits with the crew member. Nine skills (piloting, data processing, research, doctoring, bio-culturing, refinement, gunnery, construction, repair) start at 0, rise with use, and have a soft maximum at level 30. The Jobs tab of the crew panel sets priorities from 0 to 4 per job kind, shows skills and open jobs, and cancels jobs nobody has taken. Unconscious and dead crew release their jobs. Not yet: equipment, job markers on the map, and undo does not revert queued jobs (cancel them in the Jobs tab).
- **M5a (crew, placeholder numbers):** Nine crew members start on the bunks of the example ship, each with food, water, rest, and a body with parts (lungs, kidneys, liver, spine, legs and more). They walk over the floor (A* pathfinding, doors and machine footprints block the way), eat and drink when hungry (faster in crew quarters), sleep on a bunk when tired (on the floor if there is no bunk), and breathe from their room. Hypoxia makes them move to breathable air; a crew member who starves, dehydrates, suffocates or loses a vital part dies and leaves a corpse that decays over four days. Crew dots and corpse crosses show on the map; the Simulation panel lists the crew's needs and conditions. Save format v7 keeps the crew and corpses; older saves get a new crew on their bunks. Not in M5a yet: orders and jobs, fever, genetics, prosthetics, the sarcophagus and the airlock (see [docs/05-crew-plan.md](docs/05-crew-plan.md)).
- **Indev 0.4:** Shapes for the paint tools (freeform, L-shaped and parallel lines, straight lines; rectangles, fixed-size rectangles, rounded rectangles, grids, inverse grids, checkerboards; circles, fixed-size ellipses, arcs). Freeform brush with Mini (one triangle), Regular (one square) and Large sizes (`[` and `]`). Walls use the outline of area shapes. Cut cables (`J`, random with `Y`) and repair (`H`, a breach or a cut cable). Oxygen outlets are machines (one square). Algae tanks feed oxygen only into the powered outlets they are piped to, and each outlet releases it into its room. Connectors are no longer everywhere: the example ship has cables from the reactor to every machine and pipes from the algae tanks to every outlet, each as one path, so a cut cable can cut off the machines behind it. Biomass from algae feeds the hydroponic beds; crew wastewater is recycled at 85 % per recycler. Ice chunks drift within reach and are grabbed with `G`. The Problems view (`V`) colors machines by issue and the status bar gives the reason. The top bar's height sets where the side panels start. Save format v6; v4 and v5 files still load (v5 vents become oxygen outlets). Tests: two new files (`shapes`, `indev04`), and older tests updated for the new rules (save version, oxygen needs an outlet).
- **Indev 0.3:** Rotate machines (`R`, only the facing changes) and switch them (`E`). Cables (`K`) and pipes (`L`). Simulation with start/pause (`P`), speed (`T`), views Normal/Power/Air (`V`), create leaks (`X`) and seal them (`C`). The reactor needs a cooling loop in its room. Shutdown by priority, battery, oxygen, bulkheads, water and food cycle. The example ship has cables and pipes. Save format v4 (square grid); older save files (triangle grid) are not loaded and the example ship is used instead. 39 tests.
- **Indev 0.2:** Area tool (`B`), machines with room types, save format v2.
- **Indev 0.1:** Grid, floor, walls, doors, saving as JSON.

Open items are listed under "Status" in [docs/04-implementation-plan.md](docs/04-implementation-plan.md).

## Getting started
```bash
npm install
npm run dev      # development server, then open http://localhost:5173
npm test         # quick tests (under a minute)
npm run test:long   # whole 30-day voyages (minutes), after changes to the simulation rules
npm run balance  # balance table over many seeds (hours)
npm run build    # type check and production build
```

## Documents
| File | Contents |
|---|---|
| [docs/01-review.md](docs/01-review.md) | Review of the ideas and **decisions made** |
| [docs/02-vision.md](docs/02-vision.md) | Vision, pillars, look, references |
| [docs/03-game-design.md](docs/03-game-design.md) | Triangle grid, rooms, energy, cycle, air, crew, controls |
| [docs/04-implementation-plan.md](docs/04-implementation-plan.md) | Technology (browser, later Godot), milestones M0–M6, first tasks |
| [docs/05-crew-plan.md](docs/05-crew-plan.md) | Crew plan in three phases (M5a–M5c), with status |
| [docs/Crew mechanics.md](docs/Crew%20mechanics.md) | How the crew works: body, needs, death, fever, jobs, and what is built |

## Viewing the mockup (concept stage)
Open `mockups/ship-topdown.html` in a browser; no installation is needed.

- **Scroll wheel:** zoom · **Drag:** pan · **Click on a room:** info
- At the bottom: **Power** and **Oxygen** overlays, speed

The mockup is not a simulation; the values are examples.

## Technology
- **Now:** Browser with TypeScript, Vite and Canvas 2D (PixiJS if needed), tests with Vitest.
- **Later:** A switch to Godot 4 is possible. That is why the simulation stays free of browser code, and data and save games are stored as JSON.

## Next steps
Milestone M6, the playable ship: events inside the ship (fire, reactor fluctuation, algae die-off, clogged filter), a ship log and warnings, a 30-day sandbox, and a playtest with someone new. See [docs/04-implementation-plan.md](docs/04-implementation-plan.md#m6--playable-ship-approx-23-weeks).

## To do: simulation speed
A 30-day run of the example ship takes about 2 minutes on the development machine (about 5.5 s per game day). The tests that need such runs are in `tests/long` and `tests/balance`, outside `npm test`. The cost is spread over many small per-crew calculations in `body.ts`, `items.ts`, `crew.ts` and `grid.ts` (`parseCell`), not one hotspot. Speed up the simulation in measured steps, checking the balance tests after each one. The 30-day test (`tests/long/voyage.test.ts`) checks the game outcome only, not speed.

## Reminder: line endings
Some files in the working copy use CRLF and others LF, after edits from several sessions. Git on this machine (`core.autocrlf = true`) converts them on commit, so the committed files are fine, but the working copy is mixed and git prints "LF will be replaced by CRLF" warnings. To do: convert all source files to one line ending, and once that is done, add a `.gitattributes` file so it stays that way.
