# 01 · Review of the ideas

Honest review of the first brainstorm: what is strong, what is unclear, where it gets critical, and what could be improved.

## Decisions (as of Dec 19, 2026)

The questions below have since been answered. Where the review text differs from this table, the table applies.

| Question | Decision |
|---|---|
| Grid | Originally a **triangle grid** instead of hexagons. **Changed in Indev 0.3 to a square grid**: each square is split into four right isosceles triangles by its diagonals. **One triangle = one floor cell**, four triangles make a square (sprites and machines use squares). |
| System or room? | **System = machine in a room.** Moving means dismantling, carrying, reassembling. |
| System list | No problem: the list was *system name → function in one word* (e.g. sensors → navigation). |
| Life support | **Four parts:** algae center, food production, water extraction, recycling. |
| Where does the ice come from? | Long term as proposed (ship flies to the asteroid field, grabber arm, hangar, crew carries). But that needs an interactive star system → **comes only once the ship works well.** Until then a simple placeholder (see game design). |
| Air | **As proposed:** pipes to vents, air value per room, doors separate rooms, hull breach, bulkheads. |
| Crew | **Control indirectly** (orders + priorities). |
| Goal, weapons, lab, sickbay | **Deliberately postponed.** They depend on mechanics outside the ship. Ideas exist, but a working ship comes first. |
| Engine | **Browser first** (TypeScript), **later a switch to Godot** is possible. |

**Guideline: a ship that works as a system first.** Everything outside the hull comes later.

---

## What is really good

| Idea | Why it works |
|---|---|
| **Systems are physical rooms** | The ship becomes the game board. Where the reactor stands is a real decision (protected in the middle? close to the engine room?). FTL has rooms but no real build planning. RimWorld has build planning but no ship. You combine both. |
| **Systems can be moved** | This is the real core: the ship is never finished; you **rebuild it** when the situation changes. That creates long-term motivation. |
| **Closed life-support cycle** | Water → algae → oxygen, water → food, everything via recycling. It is a small, understandable economy with a built-in "leak" (water is lost, so ice must come in). Exactly the kind of thing that carries a survival game. |
| **Base load + active load** | Forces energy management: running weapons and drive at full power at the same time is not possible. These are the good, hard decisions. |
| **Energy and oxygen networks as lines** | Networks make the layout important. One hit on the wrong line cuts off three rooms. |
| **Hexagons instead of squares** | Instantly recognizable and different from RimWorld/Prison Architect. Six equal neighbors → more organic ship shapes, better paths. |
| **Clear anti-references** ("not 7–8 hexes wide, no single-colored blocks") | Very helpful. It directly sets the scale: one hex is a *floor cell*, not a *module*. |

---

## What is unclear (please decide)

### 1. What is a hex? (most important question)
Two readings are mixed in the text:
- **A) One hex is a floor cell** (~1.5 m, one crew member stands on it). Rooms consist of 20–60 hexes, machines of 1–7 hexes. → *RimWorld scale.*
- **B) One hex is a whole module/system.** → exactly the "7–8 hexes wide, large single-colored blocks" that you *do not* want.

**Recommendation: A.** The mockup is built this way: ship about 52 × 26 hexes, roughly 900 floor cells.

### 2. Is the system the room or the machine in the room?
"Systems do not have to stay in their rooms" only works cleanly if you separate:
- **Room** = hex area enclosed by walls (detected automatically, as in Prison Architect).
- **System** = machine (multi-hex object) that stands in a room: reactor core, algae tank, navigation console …
- **Room type** comes from its contents: a room with a reactor core + minimum size + cooling *is* a reactor room.

Moving then means: the crew dismantles the machine, carries it, and reassembles it elsewhere. Meanwhile the system is offline. **That is far more interesting as gameplay** than a "move system" button.

### 3. Double terms in the system list
The list apparently consists of pairs *room → function* (bridge → control, reactor → energy …). For "sensors → navigation" it is unclear: is *sensors* a room inside, or a sensor array on the outer hull? Proposal: **sensor room inside + antennas/dish outside on the hull**, which only work when mounted on the outer wall. The same principle for weapons (gun turret must sit on the hull) and the drive (nozzles at the back).

### 4. "Still three systems" – it is four
Algae center, food production, water extraction **and recycling**. Recycling is missing from the enumeration but, according to the text, is a prerequisite for everything else. Proposal: life support = 4 rooms (see cycle in the game design).

### 5. Where does the asteroid ice come from, concretely?
"Mechanism that extracts water from asteroids" – but how does the asteroid get to the ship?
- The ship flies to the asteroid field (needs navigation + drive + time),
- A drone/grabber arm pulls ice chunks into a **hangar with an airlock**,
- The crew carries the ice to processing.

This suddenly ties navigation, drive, hangar and crew work to water. Good – that is exactly what should be linked.

### 6. Pipes or room air?
"Oxygen pipe network that maintains pressure everywhere" – is a pipe network enough, or does each room have its own air? Proposal: **both, kept simple**: pipes bring O₂ to vent outlets, each room has an air value, doors separate rooms. Hull breach → room loses air, bulkheads close. That produces the best crisis moments (decompression!).

### 7. What is the goal of the game?
Completely missing. Survival? A journey to a destination? Exploration? Combat? This determines what weapons, lab and sensors are actually for. → Proposal in the vision: **expedition through a sector, survival as the core.**

### 8. Who do the weapons defend against? What does the lab research? What does the sickbay heal?
Every system needs at least **one clear reason** for being used:
- Weapons: shoot down micrometeorites (point defense), later pirates/drones.
- Lab: research tree (better recycling, larger reactors, mining drones), analyze samples from anomalies.
- Sickbay: injuries from accidents, decompression, fire, radiation; diseases.

### 9. Do you control the crew directly?
RimWorld/Prison Architect are *indirect* (orders + priorities; people act on their own). Proposal: **indirect** for crew work, **direct** for captain's commands (course, alert level, power distribution).

---

## Critical points / risks

1. **Scope.** A RimWorld-style simulation + building + two networks + crew AI + spaceflight + combat is a lot. RimWorld took years. → A small, playable goal first (see implementation plan, milestone "Survival in the asteroid belt").
2. **Walls on hexagons quickly look wrong.** With "pointed" hexes (point at the top), horizontal walls are straight, vertical walls become zigzag. Solution: walls lie on the **edges** of the hex (thin walls as in Prison Architect), not as whole wall hexes as in RimWorld. The mockup shows how this looks – the zigzag reads more like ship armor than like an error.
3. **Furniture on hexes.** Rectangular beds, tables, consoles do not fit hexes perfectly. Solution: objects occupy hex groups but are drawn freely (not hex-exact). See mockup.
4. **Readability.** Many networks + many rooms = flood of information. Without good **overlays** for energy/oxygen/water the ship becomes "unmanageable". Overlays are mandatory, not an extra.
5. **Base load for "unused" systems.** If systems can never be switched off, base load is just a constant – not a decision. Proposal: systems can be **off / standby / active**; spinning up from "off" takes time. Then it gets interesting (switch off weapons to save energy – but what if pirates come?).
6. **What happens when power runs short?** Must be defined: a **priority list**. When short, the lowest priorities drop first. Plus a **battery buffer** so that not everything fails at once.

---

## Improvements and creative ideas

- **Crew as conveyor belt.** Ice, food, spare parts are *carried*. Long paths = slow ship. That makes the layout truly important.
- **Heat as a third network (later).** Reactor and drive generate heat; radiators on the outer hull dump it. Realistic and gives the outer hull a function. Only *after* the first playable version.
- **Bulkhead doors.** Doors close automatically on pressure loss. The player can seal rooms or deliberately vent them (put out fires!).
- **The ship grows.** From asteroids you get ore besides ice → new hull hex → the ship gets bigger. The starting hull is small, the final ship belongs to the player.
- **Events that test the systems:** micrometeorite showers (weapons, hull), reactor fluctuation (energy), algae die-off (O₂), disease (sickbay), anomaly (lab, sensors).
- **Ship log.** Automatically written events ("Day 14: hull breach in the lab, Ada injured"). Turns simulation into stories – that is RimWorld's secret.
- **Realistic backgrounds** fit well: dark space, planet, nebula, asteroid chunks – the ship itself stays clear and readable in the foreground.

---

## Still open

The original questions are decided (see table above). Everything outside the ship is deliberately left open: game goal, star system, enemies, research tree, diseases. These points will be tackled once the ship works.
