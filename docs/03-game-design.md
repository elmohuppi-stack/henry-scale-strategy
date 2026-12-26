# 03 · Game design

First draft. Numbers are starting values for trying things out, not final.

**Scope of this phase: only the ship.** Everything outside the hull (star system, travel, enemies, game goal) is collected in section 9 as "later".

## 1. Grid and scale
- **Square grid:** each square is split into **four right isosceles triangles** by its two diagonals.
- **One triangle = one floor cell.** Side of a square ≈ 1.4 m. Four triangles make one square.
- **Grid lines** run horizontally, vertically and on both diagonals (0°, 45°, 90°, 135°). Every wall is a **straight line** in one of these directions.
- **Walls are wall tiles (triangles), doors are whole squares.** A wall between two rooms is the edge between floor and a wall tile. The hull is the set of edges between a wall tile and space. Door squares are walkable and belong to no room; an airlock is a door group with space on one side.
- **Room shapes:** rectangles and any unions of squares. Rooms are made of whole squares, so walls stay on the square grid.
- **Size:** the example ship is about 66 squares wide and 24 high, with roughly 976 squares, i.e. about 3,900 triangles (floor cells). A room has 40–500 triangles.

### Coordinates in the code
- A triangle is `(i, j, d)`: square `(i, j)` and side index `d` = 0 bottom, 1 right, 2 top, 3 left.
- Each triangle has **3 neighbors**: two siblings in the same square (across the half-diagonals) and one triangle across the square side (`src/sim/grid.ts`).
- Lattice points: square corners at whole coordinates, square centers at half coordinates. Rooms can be described as polygons on square corners (`src/sim/defaultShip.ts`).

### Consequences
- **Paths:** triangles have 3 neighbors each; diagonal steps inside a square are short. Pathfinding on the triangle graph, then smooth the paths (line-of-sight shortcut, "string pulling").
- **Machines** cover whole squares (four triangles each): 1 square (radius 0), a plus of 5 squares (radius 1) or a 3 × 3 block (radius 1.5). They must sit entirely on floor, in one room.

## 2. Rooms and systems
**Room** = area enclosed by walls (automatic detection via flood fill).
**System** = machine in a room. The room gets its type from the machine, the minimum size and the required equipment.

| System | Function | Required machine | Extra condition | Base load | Active load |
|---|---|---|---|---|---|
| Bridge | Control | Command console | – | 4 MW | +6 MW |
| Sensors | Navigation | Sensor computer | Antenna on the outer hull | 3 | +8 |
| Reactor | Power | Reactor core (hexagon) | Cooling | – | produces 120 |
| Engine room | Propulsion | Engine | Nozzle on the rear hull | 5 | +30 |
| Crew quarters | Crew | Bunks (1 per person) | – | 2 | – |
| Sickbay | Healing | Med bed | – | 2 | +6 |
| Lab | Research | Research station | – | 3 | +10 |
| Weapons system | Defense | Gun turret | On the outer hull | 2 | +25 |
| Algae center | Oxygen | Algae tank | – | 6 | (always on) |
| Food production | Food | Hydroponic bed | – | 6 | (always on) |
| Water extraction + hangar | Water | Ice melter | Airlock on the hull | 4 | +8 |
| Recycling | Cycle | Recycler | – | 5 | (always on) |

Sickbay, lab and weapons are only **built, supplied and operated** in this phase. What they are needed for (injuries, research tree, enemies) comes later.

**System states:** *Off* (0 MW, spinning up takes time) · *Standby* (base load) · *Active* (base load + active load). Life support only knows *Active* or *Off*.

**A system works when it:**
- stands inside the hull,
- is connected to the power grid,
- if required, is connected to the O₂ or water network,
- can be reached by the crew through doors,
- if required, has contact with the outer hull.

**Moving:** order "dismantle" → the crew dismantles, the system is offline → they carry the parts → they reassemble at the target location. This costs time, but no material.

## 3. Energy
- The reactor produces power (120 MW), but **only with a cooling loop in the same room**. Without cooling it delivers nothing.
- **Cables** lie on floor cells and connect the systems. Power only flows through cables and machines. A cable may run through a wall; walls do not cut the power. Whoever removes a cable breaks the circuit.
- A **battery** buffers peaks (200 MWs per battery). It fills gaps until it is empty.
- **Priorities** per machine: **1 = most important**, it is switched off **last** when power is short. When short, the highest numbers drop first (brownout). Life support has priority 1 to 2.
- A damaged cable leaves everything behind it without power until it is repaired or rerouted. That is why ring circuits are worthwhile (built, see status).

**Status (Indev 0.3, ring circuits in SM6 phase 0):** Cable network, ring circuits, loads, states, batteries and shutdown are implemented. Open: loads are only placeholders.

## 4. Life support – the cycle (4 parts)

```mermaid
flowchart LR
    IceSupply[(Ice supply in the hangar)] -->|Crew carries| Ice[Water extraction]
    Ice -->|Water| Tank[(Water tank)]
    Tank --> Algae[Algae center]
    Tank --> Food[Food production]
    Algae -->|O₂| O2Net((O₂ network))
    Algae -->|Biomass| Food
    O2Net --> Crew
    Food -->|Food| Crew
    Tank -->|Drinking water| Crew
    Crew -->|CO₂, wastewater, waste| Recycling[Recycling]
    Recycling -->|~85 % water back| Tank
    Recycling -->|Nutrients| Food
    Recycling -->|CO₂| Algae
```

- **The leak:** recycling only recovers ~85 % of the water. That is why ice must come in regularly.
- **If recycling fails:** the algae get no CO₂ and no water, the food gets no nutrients. Both only continue running from the tanks, and a countdown begins.
- **Consumption** per person and day (starting values): 1 unit O₂, 1 food, 3 water.

### Ice supply in this phase (placeholder)
There is no star system yet. Until then:
- The ship starts with an **ice supply in the hangar** (e.g. for 20 days).
- Now and then an **ice chunk drifts within reach**, a simple timed event. The grabber arm pulls it in through the airlock, and the crew carries it to water extraction.

This lets you already test the hangar, airlock, carrying and the water cycle. Later the star system replaces the placeholder.

## 5. Atmosphere
- Every closed room holds **O₂ and CO₂**, shown as a level in kPa (its amount divided by the room's size). Standard air is about 21 kPa O₂ and 0.4 kPa CO₂. There is no nitrogen.
- Crew take O₂ from their room's air and put CO₂ back.
- **Algae tanks** turn CO₂ into O₂ in their own room, one for one, while they have water.
- Two **pipe networks** (O₂ and CO₂) run through the ship. An **air pump** (needs power) must be on a network for its vents to work. **O₂ and CO₂ tanks** store gas. Each room has vents: an O₂ outlet and a CO₂ intake in most rooms, an O₂ intake and a CO₂ inlet in the algae center.
- A **System Terminal** (powered, active, pipe-connected) seals a breached room against injection: the gas stays in the tanks.
- Open doors equalize the gas between rooms. **Bulkheads** close automatically when the pressure difference is large. A **hull breach** leaks the room's gas. The crew must get out or repair it.

**Status (oxygen overhaul, merged into `main`):** the room model, networks, tanks, pump, vents, System Terminal, suffocation and oxygen poisoning are built, with sprites for the eight oxygen machines (SM6 phase 0). Design and as-built notes: [Oxygen_overhaul_plan.md](Oxygen_overhaul_plan.md).
- Bad air: suffocation (too little O₂ or too much CO₂) and oxygen poisoning (too much O₂). See [Crew mechanics.md](Crew%20mechanics.md).

## 6. Crew

**Status (M5):** built as described here: orders and priorities, jobs, relocation, burial, fever and the sickbay. Not built: the airlock doors and cycle (one pressure pump jettisons corpses) and the equipment slot. Details in [Crew mechanics.md](Crew%20mechanics.md).
- 6–10 people at the start. Each has 2–3 **skills** (engineering, medicine, research, piloting, weapons) and **needs** (air, food, sleep, mood).
- **Indirect control:** orders (build, carry, repair, operate, relocate) and priorities per person, as in RimWorld.
- Captain's commands act directly: alert level, power priorities, system states.
- Pathfinding: A* on the triangle graph, doors are passages, then smooth the paths.
- Some systems need **operation** (bridge, sensors). Without a person they work worse.

## 7. Events in the ship (first phase)
These events test the ship and need no outside world:

| Event | Tests |
|---|---|
| Hull breach (micrometeorite) | Air, bulkheads, repair |
| Cable damage | Power grid, rerouting |
| Reactor fluctuation | Priorities, battery |
| Algae die-off | O₂ reserve |
| Clogged filter (recycling) | Water cycle, maintenance |
| Fire | Venting the room, crew |

Built in SM6: the events come from the event director (phase 9, difficulty Calm, Normal or Hard; off in free build). Fire, extinguishing, sealed doors and the emergency vent are phase 10. The die-off and the filter clog are in the same director. See [SM6 super plan](SM6_super_plan.md) and [docs/SM6/](SM6/).

## 8. Controls (so that it becomes "reasonably manageable")
- **Pausable real time**, speed 1× / 3× / 9× / 15× (keys 1–4; Space pauses).
- **Ship log** (bottom left) records breaches, cables, crew, deaths, failed jobs and machine failures with their game time. Click an entry to jump to its place. **Alerts** (bottom right) appear for danger entries and pause the game, unless "Pause on danger" is unticked. The **resource bar** under the top bar shows day, power, O₂, CO₂, water, food, ice and crew, with trends.
- **Overlays:** power, O₂ and CO₂, water.
- **Clicking a room** opens an info box: system, state, consumption, assigned crew, buttons Off / Standby / Active.
- **Build bar** on the left: floor, wall, door, machines, cables.
- **Resource bar** on top: power, O₂, water, food, crew.
- **Warnings** appear as symbols on the room and in the log.
- **Sandbox goal** for this phase: can the ship hold out for 30 days without anyone dying?

## 9. Later (deliberately postponed)
These points need mechanics outside the ship. Ideas exist, but they will only be implemented once the ship works well:
- **Interactive star system:** fly to the asteroid field (navigation + drive + time), mine comets and asteroids
- **Game goal** and scenarios, victory and defeat
- **Enemies** for the weapons system
- **Research tree** for the lab
- **Injuries and diseases** for the sickbay
- **Heat** as a third network, enlarging the ship
