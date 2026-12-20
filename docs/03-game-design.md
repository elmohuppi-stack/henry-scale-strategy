# 03 · Game design

First draft. Numbers are starting values for trying things out, not final.

**Scope of this phase: only the ship.** Everything outside the hull (star system, travel, enemies, game goal) is collected in section 9 as "later".

## 1. Grid and scale
- **Triangle grid:** equilateral triangles, alternating with the point up and down.
- **One triangle = one floor cell.** Edge length ≈ 1.4 m.
- **Grid lines** run in three directions: horizontal and twice diagonal (±60°). Every wall is a **straight line** in one of these directions. Vertical walls do not exist.
- **Walls and doors lie on triangle edges.** The hull consists of all edges between the ship and space.
- **Room shapes:** trapezoids, rhombuses, hexagons, triangles. Typical are trapezoids that lie alternately wide and narrow along the central corridor and share a diagonal wall (see mockup).
- **Size:** the starting ship is about 130 cells long and about 23 cells high, with roughly 2,500 floor cells. An average room has 100–250 cells.

### Coordinates in the code
- A cell is `(c, r)`: `r` is the row, `c` is the column (half steps).
- `(c + r)` even → point up, odd → point down.
- Each cell has **3 neighbors**: left `(c-1, r)`, right `(c+1, r)`, and vertical `(c, r+1)` (point up) or `(c, r-1)` (point down).
- Lattice points are `(m, j)` with `m + j` odd. Rooms can be described as polygons on lattice points.

### Consequences
- **Paths:** only 3 neighbors per cell → raw paths are zigzag. Pathfinding on the triangle graph, then smooth the paths (line-of-sight shortcut, "string pulling").
- **Furniture and machines** cover groups of triangles. Typical shapes: rhombus (2), trapezoid (3), hexagon (6), large triangle (4 or 9). They are drawn freely, not cell-exact.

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
- A damaged cable leaves everything behind it without power until it is repaired or rerouted. That is why ring circuits are worthwhile (not yet implemented, see status).

**Status (Indev 0.3):** Cable network, loads, states, batteries and shutdown are implemented. Open: cable repair, ring circuits as a bonus, loads are only placeholders.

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
- Every room has an **air value** (0–100 %).
- **O₂ pipes** bring oxygen to **vent outlets** in the rooms.
- Open doors equalize the air between rooms. **Bulkheads** close automatically when pressure drops.
- A **hull breach** lets the room lose air. The crew must get out or repair it.
- Below 60 % the crew becomes slow; below 30 % they lose consciousness.

## 6. Crew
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

## 8. Controls (so that it becomes "reasonably manageable")
- **Pausable real time**, speed 1× / 2× / 3×.
- **Overlays:** power, oxygen, water.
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
