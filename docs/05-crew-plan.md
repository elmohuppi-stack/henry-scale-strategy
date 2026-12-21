# 05 · Crew plan (M5)

Plan for the crew milestone. The design decisions come from the crew discussion; the open points are listed at the end.
The detailed rules and the technical design are in [Crew mechanics.md](Crew%20mechanics.md).
Numbers are placeholders, like everywhere else in the simulation.

**Status:** M5a, M5b and M5c are built. The notes under each phase say what differs from the plan. Mechanics as built: [Crew mechanics.md](Crew%20mechanics.md).

**M5 is done when** a crew member independently rebuilds a relocated algae tank, and the crew eats and sleeps in between.

## Design summary

A crew member has five sections. Four are built in M5; Sorcery is left out.

| Section | Content |
|---|---|
| Physiology | The body: parts, capacities, conditions, morphology, genetics. Everything about the body lives here. |
| Needs | Food, water, oxygen, rest. |
| Competency | Skills (what they are good at). |
| Equipment | What they carry or wear. |
| Sorcery | Not included. Only for crew with a base magical connection. |

**One source of truth.** Needs are stored values. Conditions such as malnourished, dehydrated, suffocation, oxygen poisoning and sleep deprived are *derived* from them and shown in Physiology. Nothing is counted twice.

### Body

RimWorld's body tree, adjusted:

- **Removed:** Waist. Breathing from neck, ribcage and nose (breathing comes from the lungs only).
- **Vital** (death if destroyed): torso, heart, neck, head, brain.
- **Paired parts** (lungs, eyes, ears, arms, legs, kidneys): each side is a share of the capacity; both lost = zero.
- **Moving:** zero if the spine is compromised, zero if both legs are lost.
- **Immunity:** liver lost = 5 %; one kidney lost = halved; both kidneys lost = 5 %; liver and both kidneys lost = no immunity gain at all.

| Capacity | Parts | If all lost |
|---|---|---|
| Sight | Eyes | Intuitive stats severely reduced |
| Hearing | Ears | Intuitive stats severely reduced |
| Moving | Spine, legs, feet | Cannot move |
| Manipulation | Arms, hands | Cannot do anything |
| Digestion | Stomach, liver | Cannot eat |
| Breathing | Lungs | Suffocation builds up as in vacuum |
| Blood filtration | Kidneys, liver | Immunity reduced (see above) |
| Talking | Jaw, neck | Cannot speak |
| Blood pumping | Heart | Fatal |
| Consciousness | Brain | Fatal |

### Morphology and genetics

- A **part** carries its physical effects. A gene can grant a part (claw hands). Replacing the part with a prosthetic removes the claw hands' effects; the gene stays in the genetics.
- A gene can also grant a **condition** or an action (metabolic overdrive: boosts everything, doubles food, water and oxygen use). Conditions stay with the person, whatever their parts.
- Physical traits (frail, sturdy) show in Physiology; psychological traits do not.

### Needs

| Need | Condition when low | At full condition |
|---|---|---|
| Food | Malnourished | Death |
| Water | Dehydrated | Death |
| Oxygen | Suffocation | Death |
| Rest | Sleep deprived | Unconscious (a rising random chance before that) |

### Death, decay, burial

- A dead crew member becomes a **corpse** on the triangle where they died.
- **Decay:** four stages, one per game day: fresh, bloated, rotting, skeletal. Each stage releases more **contamination**.
- **Contamination** is a value per triangle, like air. It spreads the same way: inside a room, and through open doors only.
- A **sarcophagus** (a machine, needs power) buries a corpse and ends its decay.
- The **airlock** jettisons a corpse.

### Airlock

- A room at the end of the ship with two **airlock doors**: an inner door and a hull door, never open at the same time.
- A **pressure pump** (a machine, needs power) empties the room's air before the hull door opens, and refills it afterwards.
- Jettison: put the corpse in the airlock, pump out, open the hull door; the corpse is gone.

### Infection (placeholder)

- **Fever** is the first and only infection. It lowers consciousness, in stages: mild, severe, critical. Untreated critical fever is fatal.
- It spreads **only through contamination**: a crew member on a contaminated triangle has a chance per second to catch it, reduced by immunity.
- The **sickbay** (med bed) treats it. No medicine yet.

## Phases

M5 is too large for one step. It is split into three phases. Each ends with something playable and its own tests.

### M5a · Crew that lives on the ship

**Status: done** (commit `dc7e8e2`).

Goal: crew members walk the ship, eat, drink, breathe, sleep and can die.

1. **Crew model** (`src/sim/crew.ts`): id, name, position (a triangle), path, needs, body state, conditions, traits, state (awake, asleep, unconscious, dead).
2. **Body data** (`src/sim/body.ts`): the body tree as data (part, parent, capacities, group, vital, special rule). A function computes each capacity from the parts, with the group, spine and immunity rules. Pure functions, fully tested.
3. **Needs and conditions:** needs fall over time; conditions are derived from them; fatal and unconsciousness rules.
4. **Replace `CREW = 9`:** water, food and air use come from the living crew. Air is breathed **where each crew member stands**, not averaged over the ship. Suffocation comes from the O₂ and CO₂ of their room. The 30-day balance tests have to be checked again.
5. **Pathfinding:** A* over floor triangles. Walls block; doors pass unless closed by pressure. Paths are cached and recomputed when the ship changes. Smoothing comes later.
6. **Simple behavior:** a crew member picks the most urgent need and meets it. Eating and drinking work anywhere, three times faster in crew quarters. Sleep in a bunk; the example ship gets 4 more bunks (9 for 9 crew).
7. **Death:** a corpse with its decay stage. No contamination yet (it only matters with fever, in M5c).
8. **Interface:** crew drawn on the ship; a crew list; a crew panel with Needs and a Physiology tab (body list with capacities, conditions). A Crew view (`V`) or a toggle.
9. **Save format v7:** crew and corpses. v6 files still load and get a default crew.

Done when: the example ship runs 10 game days with a crew that eats, drinks, sleeps and breathes on its own, and a crew member in a room with a hull breach develops suffocation and dies.

### M5b · Orders and the M5 goal

**Status: done.** Built: build, repair, relocate, bury and jettison jobs; priorities 0 to 4 (0 = never); nine skills with a soft maximum at 30; Jobs tab in the crew panel; sarcophagus and pressure pump. Not built: the equipment slot, the airlock doors and cycle (the pressure pump jettisons directly), job markers on the map, and undo does not revert queued jobs.

Goal: the crew works on the ship, and the M5 done-when is met.

1. **Jobs:** build, carry, repair, operate, relocate a machine. A job has a place, a duration and a skill.
2. **Competency:** skills that change job speed.
3. **Priorities** per crew member and job type (a grid in the interface).
4. **Building takes work:** machines, cables, pipes, walls and doors placed in build mode become **plans**; the crew builds them. Repairs (cut cables, breaches) are no longer instant.
5. **Relocate:** a machine is dismantled, carried and rebuilt by the crew.
6. **Sarcophagus and airlock:** the sarcophagus machine; airlock doors (a new kind of door in the ship model) and the pressure pump; carrying a corpse to either.
7. **Equipment:** a first slot (for example a tool or an EVA suit). Minimal.

Done when: the player relocates an algae tank, the crew dismantles, carries and rebuilds it on its own, and eats and sleeps in between. **This completes M5.**

### M5c · Body depth and fever

**Status: done.** Built: contamination per triangle with spread and fade; fever with severity, consciousness loss and death; sickbay treatment; metabolic overdrive gene and frail/sturdy traits in the model; a prosthetic fitting function. Not built: no crew member has a gene or trait yet, nothing in the game gives prosthetics, and psychological traits are missing.

Goal: the body systems that make stories.

1. **Contamination** per triangle, released by corpses by decay stage, spreading like air.
2. **Fever:** catching it from contamination, stages, effect on consciousness, treatment in the sickbay.
3. **Morphology:** prosthetics and implants replace parts.
4. **Genetics:** genes that grant parts or conditions; metabolic overdrive as the first active gene.
5. **Traits:** physical (frail, sturdy) and psychological.

Done when: a corpse left in a room gives a crew member fever, and the sickbay cures it.

## Code layout

| File | Content |
|---|---|
| `src/sim/body.ts` | Body tree data, capacity rules (pure) |
| `src/sim/crew.ts` | Crew model, needs, conditions, behavior |
| `src/sim/path.ts` | A* on triangles |
| `src/sim/jobs.ts` | Jobs and priorities (M5b) |
| `src/sim/world.ts` | Calls crew and jobs each step; corpses; later contamination |
| `src/view/renderer.ts` | Crew, corpses, plans; Crew view |
| `src/main.ts`, `index.html` | Crew list, crew panel, priority grid |
| `tests/body.test.ts`, `tests/crew.test.ts`, `tests/path.test.ts`, `tests/jobs.test.ts` | One test file per new module |

## Risks

- **Day length.** A game day stays 60 seconds for now, but will get longer later. Action times and need rates are in game time and scale with it; walking speed is in real seconds. Until then the crew sleeps about once a minute at 1× speed.
- **Balance.** Local breathing (air used where the crew stands) changes how air spreads, and the 0.4 balance numbers no longer hold.
- **Performance.** 9 crew members on about 4,000 triangles is fine for A*, but paths must be cached, not recomputed every step.
- **Scope.** Each phase is a few weeks. Finish M5a before starting M5b.

## Decisions before M5a

1. **Eating and drinking:** anywhere from the ship's stock, three times faster in crew quarters.
2. **Day length:** stays 60 seconds for now; longer later.
3. **Crew size:** 9, with 9 bunks in the example ship.
4. **Walking and action times:** walking 3 squares per real second; eating 1 game hour, drinking 15 game minutes, sleeping 8 game hours in a bunk (see [Crew mechanics.md](Crew%20mechanics.md), sections 4 and 5).

Nothing is open before M5a.
