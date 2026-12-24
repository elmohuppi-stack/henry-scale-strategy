# SM6: Super Milestone 6, the playable ship

Status: the simulation of phases 0 to 9 is built (see [SM6/README.md](SM6/README.md) for each phase's status and deviations). The UI for phases 5 to 9 and phases 10 to 12 are not built yet. The plan of action is otherwise unchanged.

Sources:
- M6 in `04-implementation-plan.md`.
- Everything in the docs that is designed but not built: `03-game-design.md`, `02-vision.md`, `01-review.md`, `05-crew-plan.md`, `Crew mechanics.md`, `Oxygen_overhaul_plan.md`.
- The code on `main` as of the oxygen overhaul commit (`54f9d3d`).

All numbers are placeholders, to be tuned in play, like everywhere else in the simulation.

**Detailed specs:** each phase is written out step by step in [SM6/](SM6/README.md). Those files have exact parameters, UI layout and texts, log entries and acceptance checks. Where a spec and this plan disagree, the spec is newer.

---

## 1. What M6 means

M6 in the implementation plan is short:

- **Events in the ship:** hull breach, cable damage, reactor fluctuation, algae die-off, clogged filter, fire.
- **Ship log, warnings, graphics at mockup level.**
- **Sandbox:** survive 30 days.
- **Done when** a stranger plays for 30 minutes and understands why something failed.

Read together with the vision, this is the point where the project stops being a ship *builder* with a simulation and becomes a *game*:
- **Something happens to you.** Events put pressure on the systems the player built.
- **The game tells the story.** The ship log retells what happened (vision pillar 4: "stories from simulation").
- **Every failure explains itself** (vision pillar 3: "always understands why").
- **There is a goal and a way to lose.**

The vision's player fantasy is the target scene: *"A meteorite shower comes. You switch off the lab, give the guns power, seal the bulkheads, and hope that the oxygen lasts."*

A day is 60 real seconds at 1×, so 30 game days is 30 real minutes at 1×. That matches the done-when test.

---

## 2. Inventory: everything SM6 collects

Each line says where it comes from and whether it is in SM6.

### From M6 itself
| Item | Status today | In SM6 |
|---|---|---|
| Hull breach event | `breachRandom` exists, only as a debug button | Yes, as a real event |
| Cable damage event | `cutRandomCable` exists, only as a debug button | Yes |
| Reactor fluctuation | Not built | Yes |
| Algae die-off | Not built | Yes |
| Clogged filter (recycling) | Not built | Yes |
| Fire | Not built | Yes |
| Ship log | Not built (only a status line and per-step `sim.notes`) | Yes |
| Warnings | Issues per machine and a warnings list in the info panel | Yes: icons on the map, alerts, log |
| Graphics at mockup level | Mostly done in M5.6. The oxygen machines (vents, tanks, pump, terminal) have no sprites. | Yes: finish it |
| Sandbox: survive 30 days | No goal, no end | Yes |

### Designed elsewhere, not built, and needed by M6
| Item | Source | Why SM6 needs it |
|---|---|---|
| Airlock doors and cycle | `Crew mechanics.md` §7 and §15; `05-crew-plan.md` M5b | Vacuum (see §3); jettison uses a shortcut today |
| Equipment slot (EVA suit) | `05-crew-plan.md` M5b item 7 | Working in vacuum (see §3) |
| "Damaged" machines | `Oxygen_overhaul_plan.md` decision 8 | Every event damages something; the terminal is meant to fail when damaged |
| O₂ from water (electrolysis) | `Oxygen_overhaul_plan.md`, "Postponed" | Breaches lose gas for good (see §3) |
| Bulkheads; deliberately venting a room to put out fires | `01-review.md`, "Improvements"; `03-game-design.md` §5 | Fire (see §3) |
| Injuries treated in the sickbay | `01-review.md` item 8 ("accidents, decompression, fire, radiation") | Fire and vacuum hurt people |
| Resource bar on top | `03-game-design.md` §8; the mockup's top bar | "Understands why": stocks at a glance |
| Warning icons on rooms, and in the log | `03-game-design.md` §8 | Same |
| Gun turret against micrometeorites | `01-review.md` item 8; vision fantasy | Gives the weapons system a reason to exist (stretch, see §7) |
| Machines that need contact with the outer hull | `03-game-design.md` §2 table (antenna, turret, nozzle, hangar airlock) | Only the turret matters in SM6 (stretch) |
| Spin-up time from Off | `03-game-design.md` §2; mockup ("powering up from Off takes 20 s") | Makes switching the turret off a real decision (stretch) |

### Stale or open housekeeping
| Item | Source |
|---|---|
| `04-implementation-plan.md` still says the oxygen overhaul is "not yet merged"; it is on `main`. | `04-implementation-plan.md` |
| Docs not yet updated for the oxygen overhaul (`03`, `04`, `Crew mechanics.md`). | `Oxygen_overhaul_plan.md`, "As built" |
| "Ring circuits not done" in `04`, but `world.ts` says "A ring of cables keeps the power on". Needs a test to settle which is true. | `04`, `world.ts` |
| `03-game-design.md` §5 still says "Below 60 % the crew becomes slow; below 30 % they lose consciousness": the old air model. | `03-game-design.md` |
| Speed in `03-game-design.md` §8 says 1× / 2× / 3×; the game has 1× / 3× / 9× / 15×. | `03-game-design.md` |

### Not in SM6 (stays postponed)
Mood and psychological traits, operation of the bridge and sensors by a person, the machine facing having an effect, genes and traits on actual crew members, prosthetics as items, heat as a network, the star system, enemies, research, a game goal beyond the sandbox, enlarging the ship as a mechanic. All of these are listed as "later" in the docs, and none is required by an SM6 item.

---

## 3. Implications: what the SM6 items force into existence

The M6 list looks like six events and a log. Followed through, it needs several new foundations. This section is the reasoning; §4 specifies the systems.

### 3.1 Hull breach → vacuum must be a real thing

**Today:**
- A hull edge is **implicit**: any edge between floor and no floor (`Ship.edgeKind` returns `'hull'`).
- Building floor at the edge of the ship seals it at once, so a room can never be open to space.
- A breach is an entry in `sim.breaches`. It leaks the room's gas at `BREACH_LOSS`, but the room stays a normal room with low numbers.

**What a breach really means:** the room is **open to space**. Following that through:

1. **The hull must be a built thing**, not a side effect of floor. Otherwise "open to space" can only happen through an event, and the crew could never be building in vacuum. → **Hull plating** (§4.1).
   - This also fits the M5.5 rule that the crew builds everything.
   - When new floor is planned at the ship's edge, it is open to space until the crew plates it. Extending the ship becomes a real operation.
2. **A room open to space is a vacuum zone.** Its gas drains to zero within seconds, not as a slow percentage. → **Exposure and vacuum** per room (§4.1).
3. **What happens to the crew in vacuum?** Today the only effect is suffocation, because O₂ is 0. Real vacuum is worse and faster: decompression injures lungs, eyes and skin. →
   - A separate acute condition, **vacuum exposure**, that also causes **injuries**. → **Injuries and healing** (§4.4).
   - Crew must **never walk into vacuum** unless protected, and must **flee** when their room vents. → Pathfinding and AI rules (§4.5).
   - A crew member who falls unconscious in vacuum dies unless someone gets them out. → A **rescue job** (§4.5).
4. **But someone has to repair the breach,** and the breach is in the vacuum room. Unprotected crew can't go there, so the breach could never be fixed. →
   - **EVA suits**: the equipment slot from M5b (§4.6).
   - A suit needs air, so it ties into the O₂ network: a **suit locker** refills suits.
5. **How does a suited crew member get into a vacuum room?** Through a door between a pressurised room and a vacuum room. Opening it vents the pressurised side. →
   - Either a small, fixed **gas loss per crossing**, or **airlocks** between zones.
   - The airlock is designed already (`Crew mechanics.md` §7) and needed anyway for jettisoning properly. → **Airlocks** (§4.7), plus the crossing loss as the simple fallback.
6. **Gas that leaves through a breach is gone for good.** The O₂ ↔ CO₂ loop is closed, so every breach, every filled new room, every airlock cycle and every door crossing shrinks the ship's total O₂. Over 30 days with events, the tanks would run dry. → **O₂ from water** (electrolysis), which ties breaches back into the ice economy (§4.8).
7. **What happens to machines in vacuum?**
   - Most don't care: the reactor, batteries, cables and pumps keep working.
   - Living systems die: algae cultures and hydroponic plants. → A **culture** value on those machines (§4.3), which is also what "algae die-off" needs.
   - Vents must not pump into a vacuum room. The System Terminal already blocks injection into breached rooms; it now blocks injection into **any exposed room**.
8. **Other things in vacuum:**
   - **Corpses** stop decaying (cold, no bacteria), and contamination doesn't spread out of a vacuum room.
   - **Fire** can't burn. That is what makes "vent the room" a way to fight fire (§3.3).
   - **Ice chunks** are outside anyway and don't change.
9. **Machines that must touch the outer hull** (turret, antenna, nozzle, hangar airlock) become checkable once the hull is a real structure. Only the turret matters for SM6.

### 3.2 Every event damages something → machines need a condition

- Clogged filter, reactor fluctuation, algae die-off and fire all mean a machine works **worse or not at all, until someone fixes it**.
- Today a machine is either there or not, and its state is Off / Ready / Active.
- The oxygen plan already left a hook: the System Terminal fails when "damaged", which doesn't exist.

→ A **condition** value per machine from 0 to 1, with breakdown, repair jobs and maintenance (§4.3).

### 3.3 Fire → many links at once

Fire is the event with the most consequences. Following it through:

- **It needs O₂ and makes CO₂.** It plugs straight into the gas model: a fire eats the room's O₂, raises its CO₂ and dies below a threshold. The vents work against it by injecting O₂. → The terminal should also **seal burning rooms** against O₂ injection, the same way it seals breached ones.
- **It damages machines.** → Machine condition (§3.2).
- **It burns crew.** → Injuries (§3.1, point 3).
- **It is fought** by crew with a job (extinguish), or by **venting the room** to space, the bulkhead idea from the review. → Venting needs a way to open a room to space on purpose: an **emergency vent** (a hull valve machine) or an airlock's hull door. That is a captain's command ("direct for captain's commands", review item 9).
- **It must start somewhere:** an electrical fault at a busy machine, or sparks from cable damage. So cable damage can chain into fire. That's the kind of story the vision wants.
- **It must look like fire,** or nobody understands it. → Visuals (§4.12).

### 3.4 Reactor fluctuation, algae die-off, clogged filter

These mostly test systems that exist:
- **Reactor fluctuation:** priorities and batteries. It needs a temporary output factor on the reactor, and a crew job to stabilise it sooner.
- **Algae die-off:** the O₂ reserve. It needs the culture value, and a reseed job that uses biomass.
- **Clogged filter:** the water cycle. It needs machine condition, and a maintenance job.

### 3.5 Events need a director

Six events that fire at random would be noise. They need:
- **pacing** (quiet at the start, harder later, gaps between events)
- **conditions** (no fire in vacuum, no algae die-off without algae)
- a **seeded random source**, so a run can be repeated (`sim.rng` exists)
- a **debug menu** to fire any event on demand.

→ An **event director** (§4.10).

### 3.6 "A stranger understands why" → the log and the explanations

- Every event, breakdown, death and failed job writes a **log entry with its cause**.
- Clicking an entry jumps the camera to the place.
- Serious entries raise an **alert** and can pause the game.
- Rooms with problems show an **icon on the map**.
- A **resource bar** shows stocks and trends.
- Failures **explain their chain of causes**, not just the last link: "Algae tank stopped: no water. The water tank is empty because the ice melter has no ice."

→ §4.9.

### 3.7 Survive 30 days → a scenario with an end

- Day counter, a goal, a win screen, a loss when everyone is dead, and a summary that retells the run from the log.
- A difficulty setting that feeds the event director.

→ §4.11.

### Dependency map

```mermaid
flowchart TD
    Hull[Hull plating & exposure] --> Vac[Vacuum effects]
    Inj[Injuries & healing] --> Vac
    Vac --> Suit[EVA suits & suit locker]
    Suit --> Air[Airlocks & door crossing]
    Hull --> Air
    Cond[Machine condition] --> Events
    Hull --> Electro[Electrolysis]
    Log[Ship log & alerts] --> Events[Event director + 5 events]
    Vac --> Events
    Cond --> Fire
    Inj --> Fire
    Air --> Fire[Fire + emergency vent]
    Events --> Fire
    Events --> Sandbox[Sandbox: 30 days]
    Fire --> Sandbox
    Electro --> Sandbox
```

---

## 4. The systems, specified

### 4.1 Hull plating and exposure (vacuum zones)

**Data:**
- `ship.hull: Set<string>`: the **built** hull edges.
- A hull edge is still an edge between floor and no floor. It is **sealed** only if it is in `ship.hull` and not breached.
- `sim.breaches` stays: a breach is a sealed edge with a hole in it.

**Orders** (`orders.ts`): new `OrderWhat` `'hull'`, keyed by edge.
- Planning floor at the ship's edge automatically adds hull orders on its new outer edges, and removes hull orders that become interior. So the player paints floor as before, and the crew plates the outside.
- Deconstructing floor turns the newly exposed edges of the neighbours into hull orders.
- Hull plating work: about 2 seconds per edge at level 0, construction skill.

**Exposure:** a room is **exposed** when one of its hull edges is unsealed (no plating, or breached).
- An exposed room loses gas through each hole: `HOLE_LOSS` per hole, as a share of the room's gas per second.
- A missing plate is a large hole (×4 of a breach).
- So a small breach in a big room takes a few seconds, and an unplated new wing is empty almost at once.
- A room is in **vacuum** when its total pressure is below `VACUUM_KPA` (2 kPa).

**Doors:** the existing rule (a door stays closed when the pressure difference is large) is the bulkhead. It already keeps vacuum out of the neighbouring room.

**Saves:**
- Old saves: every current hull edge gets plating, so old ships load sealed.
- Save version bump.

**Drawing:**
- Unplated hull edges are drawn as a dashed, open edge with a starfield glint.
- Vacuum rooms get a dark, cold blue-grey tint and a "VACUUM" label at high zoom.
- The air view shows them black.

**Tests:**
- New floor at the edge creates hull orders.
- An unplated room is exposed and drains.
- Plating it seals it.
- Old saves load fully plated.
- Doors to a vacuum room stay closed.

### 4.2 Ship log and alerts (foundation for everything after it)

This comes early because every later system writes into it. Specified in §4.9.

### 4.3 Machine condition, breakdown, repair, maintenance, culture

**Data:**
- `ship.condition: Map<anchor, number>`, 0 to 1, saved, default 1. It moves with the machine on relocation.
- `ship.culture: Map<anchor, number>`, 0 to 1, only for algae tanks and hydroponic beds. It is the living part.

**Rules:**
- **Wear:** while active, condition falls slowly (`WEAR_PER_DAY`, per machine type; most about 0.02 per day, the recycler filter faster).
- **Maintenance:** below `MAINTAIN_AT` (0.7), a maintenance job is queued automatically, like repair jobs today. It restores condition to 1. Repair skill.
- **Output:**
  - Below 0.5, output scales down with condition (recycler capacity, algae rate, melter rate, reactor output).
  - Below `BROKEN_AT` (0.2), the machine stops. Issue: "Broken: needs repair". A repair job is queued.
- **Damage** comes from events and fire. Damage at 0 = **wrecked**: the machine still stands but needs a longer repair (3× work).
- **Culture:**
  - It dies off in vacuum (falls to 0 in about 2 game hours).
  - It dies off without water or without CO₂ for more than about 1 game day.
  - It dies off in an algae die-off event.
  - At culture 0 the machine produces nothing. Job **reseed**: uses `RESEED_BIOMASS` biomass (hydroponics: seeds, also from biomass), then the culture regrows linearly over 1 game day.
- **System Terminal:** it counts as not working below `BROKEN_AT` (oxygen plan decision 8).

**Interface:**
- The condition bar is in the machine's info section.
- The Problems view colours machines by condition.
- New job kinds `maintain`, `reseed` and `stabilize` in the Jobs tab and priority grid.

**Tests:**
- Wear queues maintenance.
- A broken machine stops and a repair restarts it.
- Culture dies in vacuum and regrows after reseed.
- Condition and culture save, load and survive a relocation.

### 4.4 Injuries and healing

`body.ts` already has `damagePart` and part efficiency, but nothing heals.

- **Injury** = damage on a part, from 0 to the part's max. Lost parts stay lost, as today.
- Damage **heals slowly by itself** (`HEAL_PER_DAY`, slower for internal organs), and **three times faster in a med bed**.
- A crew member with an injury above a threshold walks to the sickbay, like fever today.
- **Sources in SM6:**
  - Vacuum exposure: lungs, eyes and skin, i.e. the torso's surface.
  - Burns from fire: random outer parts, scaled by fire intensity.
  - Breach shrapnel: a small chance at the moment of a breach, for crew within 2 squares.
- **Bleeding and infection from wounds:** postponed. Fever stays the only infection.

**Tests:** damage heals over time, faster in a med bed, and injured crew go to the sickbay.

### 4.5 Vacuum effects on crew, crew AI and rescue

**Vacuum exposure** (a new condition, separate from suffocation):
- Rises fast while an unsuited crew member stands in a vacuum room, much faster than suffocation.
- Effects:
  - Consciousness falls steeply, so they are unconscious at 0.5.
  - It causes injuries to the lungs, eyes and torso surface, proportional to time exposed.
  - Death at 1.
- **Tuning target:** a crew member caught by a sudden breach 10 squares from a door survives, with injuries. One caught 30 squares away doesn't.
- Suffocation still applies in thin air that isn't vacuum.

**Pathfinding** (`path.ts`):
- A vacuum room, or one that is draining, is **not walkable** for unsuited crew.
- For suited crew it is walkable, with an extra cost, so they prefer pressurised routes.
- A door between zones with a large pressure difference is crossable only by suited crew (see §4.7).

**Crew AI** (`crew.ts`, `decide`):
- **Flee first:** if their room is exposed and draining, walk to the nearest sealed room. This is the most urgent action, before everything else.
- **Rescue:** an unconscious crew member in vacuum or a burning room creates a **rescue job**: carry them to the nearest safe room, or to the sickbay if they are injured.
  - The job needs a suit if the place is in vacuum.
  - High priority by default (4).
- Jobs whose place is in vacuum are only taken by crew who can get a suit (§4.6).

**Corpses:** in vacuum, decay pauses. Contamination doesn't spread out of a vacuum room (no open doors to it).

**Tests:**
- An unsuited crew member never paths into vacuum.
- Crew flee a draining room.
- An unconscious crew member in vacuum is rescued by a suited one.
- Decay pauses in vacuum.

### 4.6 Equipment and EVA suits

**Equipment slot:** `CrewMember.equipment: string[]` already exists in the design (`Crew mechanics.md`, M5b). One slot is used: `'suit'`.

**Suit locker** (new machine `anzugspind`, 1 square, 0.5 MW):
- Holds 2 suits.
- It is on the **O₂ network** (pipe-connected) and refills each suit's O₂ from the O₂ tanks while powered.

**Suit:**
- Its own O₂ supply (`SUIT_O2`, about 4 game hours of breathing).
- Protects fully from vacuum exposure and bad air while it has O₂.
- Work speed × 0.7, walk speed × 0.85.

**Rules:**
- A crew member taking a job in a vacuum or bad-air room first walks to a locker, puts a suit on (a short action), does the job, then returns the suit when idle.
- If no suit is free, the job waits. Issue: "Needs an EVA suit: none free".
- Suit O₂ low: return to a locker to refill, or flee to pressurised air.

**Drawing:** suited crew are drawn with a helmet ring. The locker sprite shows its suit count.

**Example ship:** one suit locker with 2 suits near the hangar.

**Tests:** a job in vacuum takes a suit, suit O₂ falls and refills at the locker, and without a free suit the job waits.

### 4.7 Airlocks and crossing between zones

**Airlock** (as designed in `Crew mechanics.md` §7 and §15, extended):
- A door **kind**: normal or airlock. An airlock door can sit on a hull edge; a normal door can't.
- An airlock is a room with two airlock doors and a pressure pump (`schleuse`).
- **Extension:** the outer door can also lead to an **interior vacuum room**, not only to space. That's how suited crew reach a breached section without venting the corridor.
- **The cycle** is a state machine per airlock room: ready → pumping out → open → closing → pumping in.
  - Pumping out moves the gas **into the tanks** through the pump's networks, if they are connected. Otherwise it is lost to space.
  - Pumping in takes it from the tanks.
- **Jettison** (corpses, later junk) uses the real cycle instead of today's shortcut.

**Crossing a closed bulkhead without an airlock** (fallback, so small ships work):
- A suited crew member may pass a door between a pressurised and a vacuum room.
- Each crossing costs the pressurised side `DOOR_GULP` (the gas of about 6 triangles).
- This is logged ("Bo crossed into the vacuum: the corridor lost air").
- Unsuited crew never cross.

**Tests:**
- The cycle never has both doors open at once.
- Pumping out returns gas to the tanks.
- A suited crossing costs exactly `DOOR_GULP`.
- Jettison uses the cycle.

### 4.8 Electrolysis: O₂ from water

The oxygen plan's "postponed" item.

- **New machine** `elektrolyse` (Electrolyser, plus-shaped, base 4 MW and active +12 MW, on the O₂ network).
- It turns **water into O₂** and puts it into the O₂ tanks: `ELECTRO_O2_PER_L` per liter, up to `ELECTRO_L_PER_DAY`.
- It only runs while the O₂ tanks are below a set fill level (default 60 %). That keeps it from eating the water when it isn't needed.
- It is the way back after losses: breaches, filling new rooms, airlock cycles, door crossings.
- Issues: "no water", "O₂ tanks full", "not connected to O₂ pipes".
- This ties breaches to ice. A badly breached ship needs more ice.

**Tests:** water becomes O₂ in the tanks, it stops at the fill level, and it stops without water.

### 4.9 Ship log, alerts, warnings on the map, resource bar

**Log** (`sim.log`, saved, capped at 500 entries): each entry has the game time, a category (event, death, damage, job, crew, milestone), a severity (info, warning, danger), its text, and optionally a place (triangle) and a crew id.
- **Writers:** events (start and end), breaches, fires, machines breaking and being repaired, deaths and unconsciousness, conditions crossing a stage, jobs that fail (today's `notes`), suits running out, airlock cycles for jettison, each new day, and the scenario's end.
- **Panel:** bottom left, like the mockup's "Ship log". Newest on top. Filters by category. Clicking an entry moves the camera there and selects the room, machine or crew member.

**Alerts:**
- Danger entries show as a stack of cards at the right edge (like RimWorld's letters), each with a "jump to" button.
- An option (on by default) **pauses the game** on a danger alert.

**Causes:** a function `explain(issue)` follows a failure one or two steps back, using the existing issues.
- "Algae tank stopped: no water. Drinking water is 0 L: the ice melter has no ice."
- "O₂ outlet idle: the O₂ tanks are empty. The electrolyser has no water."

The log entry and the machine's tooltip both use it.

**Map icons:** a room with a problem shows a small icon at its centre: breach, vacuum, fire, no power, bad air, broken machine. Clicking the icon selects the room.

**Resource bar** (top, as in the mockup and design §8):
- Power (supply / demand), O₂ stored, CO₂ stored, water (days left), food (days left), ice, crew (alive / total).
- Each has a trend arrow and turns red when it runs out within 2 days.

**Tests:** events and deaths write entries, the log is capped and saved, and `explain` returns the expected chain for the algae / water / ice case.

### 4.10 Event director

**Module:** `src/sim/events.ts`. Pure simulation code, with no DOM.

**Director:**
- **A budget** that grows each day (`DAY_BUDGET`, scaled by difficulty). Each event has a cost.
- At random times (seeded `sim.rng`), with a minimum gap of `MIN_GAP_HOURS`, the director picks an event it can afford and whose conditions hold.
- **Quiet first days:** no events on day 1, only small ones until day 3.
- **Difficulty:** Calm, Normal or Hard (budget × 0.5, 1 or 1.6, and the gap shrinks).
- **State saved:** the budget, the next check time and the active events.
- **Debug menu:** fire any event at the pointer or at random (behind the debug toggle).

**Events:**

| Event | Cost | Conditions | Effect | Counter-play |
|---|---|---|---|---|
| **Micrometeorite** (hull breach) | 2 | a sealed hull edge exists | 1–3 breaches close together; shrapnel chance for nearby crew; a small chance to damage one machine near the hole | Terminal seals the room, crew flee, a suited repair; electrolysis replaces the lost O₂ |
| **Cable damage** | 1 | cables exist | 1–4 cables cut in one area; 15 % chance of a **fire** at the spot if the room has enough O₂ | Ring circuits, repair jobs |
| **Reactor fluctuation** | 2 | a running reactor | output × 0.4–0.7 for 2–6 game hours | Batteries, priorities, switching things off; a **stabilize** job at the reactor ends it 50 % sooner |
| **Algae die-off** | 2 | an algae tank with culture > 0 | one tank's culture → 0 | O₂ reserve in tanks, electrolysis, the reseed job |
| **Clogged filter** | 1 | a running recycler | recycler condition → 0.15 (it breaks) | Maintenance; wastewater piles up meanwhile |
| **Fire** | 3 | a room with O₂ above `FIRE_MIN_O2` and a powered machine | starts at a machine, weighted by load (an electrical fault) | Extinguish job, the terminal seals the room against O₂, emergency vent |

Stretch, only if time allows: **meteor shower** (cost 4). Several micrometeorites over 2 game hours. Each active, powered gun turret on the hull intercepts a share. This depends on the turret's hull contact and spin-up time, and gives the weapons system its first use (§7).

**Tests:**
- Same seed, same events.
- No events on day 1.
- Each event checks its conditions (no fire in vacuum, no die-off without algae).
- Each event's effect and its log entry.

### 4.11 Fire

**Data:** `sim.fire: Record<triangle, number>`, intensity 0 to 1.

**Per step:**
- **Burns** while the room's O₂ is above `FIRE_MIN_O2` (about 12 kPa). It grows with O₂.
- **Uses** O₂ and makes CO₂ in its room (`FIRE_O2_PER_S` × intensity).
- **Spreads** to neighbouring triangles in the same room, and through open doors, with a chance scaled by intensity.
- **Damages** machines on burning triangles (condition) and burns crew standing in them (injuries).
- **Goes out** below the O₂ threshold, in vacuum, or at intensity 0.

**Fighting it:**
- **Extinguish job:** auto-queued per burning room, high default priority. A crew member stands next to the fire and lowers the intensity of nearby triangles. Repair skill.
  - Crew won't enter a triangle above 0.6 intensity.
  - An extinguisher item is not needed in SM6.
- **System Terminal:** also blocks O₂ injection into a **burning** room, which starves the fire. A new terminal message: "Room sealed by System Terminal (fire)".
- **Emergency vent** (new machine `notventil`, Hull valve, 1 square, must touch a hull edge): a captain's command on its room, **Vent room / Close vent**.
  - Opening it makes the room exposed on purpose. The fire goes out, and the gas is lost.
  - The crew should be out first. The command warns if crew are inside.
  - An airlock's hull door can do the same through its cycle (§4.7).

**Drawing:** flames on burning triangles (animated with the sim clock), a dark scorch mark that stays until the room is repaired, and a fire icon on the room.

**Tests:**
- A fire uses O₂ and makes CO₂.
- It dies in vacuum and below the O₂ threshold.
- It spreads through open doors but not through closed ones.
- The extinguish job lowers it.
- The terminal seals a burning room.

### 4.12 Graphics to finish

- **Sprites** (SVG, M5.6 style) for: the four vents, the O₂ and CO₂ tanks, air pump, System Terminal, suit locker, electrolyser, hull valve and the airlock door. The pressure pump's sprite gets reused.
- **Hull plating** in the outline renderer (M5.6 phase 4). Unplated edges look open.
- **Vacuum look:** cold tint and floor frost on vacuum rooms. A short burst of particles at a new breach.
- **Fire:** flames and scorch marks.
- **Damage:** scorch and sparks on machines below `BROKEN_AT`. A small wrench icon on machines with a maintenance job.
- **Suited crew:** a helmet ring. Injured crew: a small red cross.

### 4.13 Sandbox scenario

**New game dialog:** example ship or your own, difficulty (Calm / Normal / Hard), seed.

**Goal:**
- Survive **30 game days**.
- A bonus line for "no one died", as in `03-game-design.md` §8.

**End:**
- **Win** at the start of day 31.
- **Loss** when every crew member is dead.

**Summary screen:** days survived, deaths, events survived by type, breaches repaired, fires put out, the lowest O₂ reserve, and the 10 most important log entries.

**Continue playing** after a win is allowed: the director keeps going.

---

## 5. The super plan: implementation order

Each phase is its own branch. It is merged into `main` once tests and build pass. Each phase ends with something you can play or show.

| # | Phase | Contains | Done when |
|---|---|---|---|
| **0** | Housekeeping | Update `03`, `04` and `Crew mechanics.md` for the oxygen overhaul; settle ring circuits with a test; sprites for the oxygen machines; a **headless 30-day test harness** (seeded run of the example ship, used by every later phase to check balance) | Docs match the code; the harness runs 30 days in a test |
| **1** | Ship log, alerts, resource bar | §4.9 without `explain` chains for systems that don't exist yet; turn today's `notes` and warnings into log entries | Every breach, death and failed job shows in the log; clicking jumps the camera |
| **2** | Hull plating and exposure | §4.1: `ship.hull`, hull orders, exposure, vacuum rooms, terminal blocks exposed rooms, save migration | A planned wing stays vacuum until plated, then fills from the tanks |
| **3** | Machine condition | §4.3: condition, wear, maintenance, breakdown, repair, culture, reseed; terminal uses condition | A worn recycler gets maintained; a broken one stops and is repaired |
| **4** | Injuries and healing | §4.4 | A damaged part heals, faster in a med bed |
| **5** | Vacuum effects on crew | §4.5: vacuum exposure, path rules, flee, rescue job, corpses in vacuum | A sudden breach: the crew flee, one is hurt, nobody walks into the vacuum |
| **6** | EVA suits | §4.6: equipment slot, suit locker, suit O₂, suited jobs, door crossing (§4.7 fallback) | A suited crew member repairs a breach inside a vacuum room |
| **7** | Airlocks | §4.7: door kind, cycle, gas back to the tanks, jettison through the cycle | A corpse is jettisoned through a full airlock cycle |
| **8** | Electrolysis | §4.8 | After a breach the O₂ tanks refill from water |
| **9** | Event director and five events | §4.10 without fire: micrometeorite, cable damage, reactor fluctuation, algae die-off, clogged filter; debug menu | A seeded 30-day run produces a sensible spread of events, and the example ship survives it on Normal (harness) |
| **10** | Fire | §4.11 and the emergency vent; the cable-damage fire chance switched on | A fire starts at a machine, spreads, is fought by the crew or by venting, and leaves damage |
| **11** | Sandbox scenario | §4.13: new game dialog, goal, win/loss, summary | A full run ends with a summary screen |
| **12** | Polish and the stranger test | §4.12 graphics left over, `explain` chains for every issue, balance with the harness on all three difficulties, then a real playtest | **M6 done-when:** a stranger plays 30 minutes and can say why each failure happened |

**Why this order:**
- The log comes first because every later phase writes into it.
- Hull and condition are the two foundations everything else stands on.
- Vacuum, suits and airlocks follow the dependency chain of §3.1.
- Electrolysis must exist before the events start draining gas.
- Fire comes last among the systems, because it uses all of them: gas, condition, injuries, terminal, venting.

**Save format:** phases 2, 3, 4, 6, 7, 9, 10 and 11 each add saved data (hull, condition and culture, injuries, equipment and lockers, door kinds and airlock states, director state and log, fire, scenario). Each bumps `SHIP_VERSION`, and older saves keep loading with defaults.

---

## 6. Risks

- **Scope.** This is the largest milestone so far, about 12 phases. Each phase must leave the game playable. Phases 0–2 are worth doing even if the rest waits.
- **Day length.** At 60 s per day, a game hour is 2.5 real seconds at 1×. Acute effects (vacuum, fire) are tuned in real time at 1× so the player can react. The docs plan a longer day later; acute rates must be checked again then.
- **Too punishing.** Vacuum, fire and permanent gas loss together can snowball. The harness (phase 0) runs all three difficulties every phase, and Calm must be survivable without a perfect layout.
- **Crew AI complexity.** Flee, rescue, suits and airlocks add rules to `decide`. Keep the rule order in one place, documented in `Crew mechanics.md`, and keep "no clever AI" (risk table in `04`).
- **Performance.** Fire per triangle and exposure checks each step. Exposure only changes when the hull changes, so it is cached with the topology. Fire only runs on burning rooms.

---

## 7. Stretch: only if time allows

- **Meteor shower and the gun turret:** turrets on the hull intercept micrometeorites while powered and active. This needs the turret's hull-contact rule and **spin-up time** from Off (about 20 s, as in the mockup). It is the vision's opening scene.
- **Sensor warning:** a powered sensor computer warns of a meteor shower 2 game hours ahead, giving time to spin up turrets. Its first use.
- **Alert level** (captain's command): Normal / Red. Red switches non-essential machines to Ready and turrets to Active in one click.

---

## 8. Questions to decide before SM6 starts

1. **Hull work from inside only?** This plan has the crew plate and repair the hull standing inside (suited, in vacuum). Walking outside the hull (EVA outside) would need exterior pathfinding and is much bigger. OK to keep it inside-only?
2. **Door crossing without an airlock:** allow it with a gas cost (this plan), or require airlocks for every entry into vacuum?
3. **Win condition:** survive 30 days, with "nobody died" as a bonus (this plan)? Or must nobody die?
4. **Auto-pause on danger alerts:** on by default (this plan)?
5. **The stretch items** (meteor shower, turret, sensor warning, alert level): part of SM6, or later?
6. **Mood:** it is listed as a crew need in `03-game-design.md` but is not built. It stays out of SM6 in this plan. Is that OK?
7. **Difficulty:** three levels (Calm / Normal / Hard) enough, or do you want a RimWorld-style choice of storyteller too?
