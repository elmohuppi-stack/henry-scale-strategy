# SM6 summary: what was built, and where it stands

This is a plain account of the whole SM6 milestone (phases 0 to 12), written from the phase files in this folder, [balance-log.md](balance-log.md) and the code. Where a phase file and the code disagree, the code is what runs; where something is open, it says so.

## 1. What the player now gets

- **A ship that tells you what happens.** A ship log with every breach, death, unconsciousness, cut cable and failed job, with game time. Clicking an entry moves the camera to the place. Alert cards, a resource bar, auto-pause on danger, and an explanation chain for each machine problem (phase 1; completed in phase 12).
- **Hull and vacuum.** Hull plating is a real structure. A breach opens a room to space, which drains to vacuum. Vacuum is deadly and fast, and crew flee it (phases 2 and 5).
- **Machines that wear out.** Machines have a condition, need maintenance, and break. Crew repair them. Algae tanks and hydroponic beds have a living culture that can die and be reseeded (phase 3).
- **Injuries.** Body parts take damage, show it, hurt and heal. Sickbay treats them (phase 4).
- **Suits and lockers.** Crew work in vacuum only in suits. Suit lockers refill suits with O₂ from the ship's network. A low suit sends its wearer back to a locker (phase 6).
- **Airlocks.** A room with two airlock doors (never open together) and a pressure pump. A cycle pumps the air out and back into the tanks. The hangar airlock is on the example ship (phase 7; placed in phase 11).
- **Electrolysis.** The electrolyser turns water into O₂ and refills the O₂ tanks, so breaches and suit refills trace back to water and ice (phase 8).
- **Events.** An event director paces six events on a budget: micrometeorite breach, cable damage, reactor fluctuation, algae die-off, clogged filter, and fire (phases 9 and 10).
- **Fire.** Fire eats O₂, makes CO₂, damages machines and burns crew, and spreads through open doors. Crew put it out, it starves of O₂, or the room is vented. Sealed doors and an emergency vent are the tools for it (phase 10).
- **A game with a goal.** New game dialog, survive 30 days, a win at the start of day 31, a loss when everyone is dead, and a summary that retells the run (phase 11).
- **Help for a stranger.** Explanations for every problem, first-time hint cards, and a playtest template (phase 12).

## 2. Difficulty options

The difficulty is chosen in the **New game** dialog. It sets the event director's pace. It applies to survive games; the free build mode has no events and no goal.

| Difficulty | Event budget per game day | Budget cap | Minimum gap between events | Quiet days at the start | Note |
|---|---|---|---|---|---|
| Calm | 0.375 | 3 | 30 sim s | 2 | Fewest events |
| Normal | 0.75 | 3.5 | 20 sim s | 1 | Default in the dialog |
| Hard | 2.5 | 7.5 | 12 sim s | 1 | Most events |

The budget refills each game day and is spent on events. A costly event waits until the budget can pay for it (phase 12). The rates are below the spec's values. Phase 9 explains why; the budget deviation is open for your review.

**Events are switched on or off** with the Events button in the top bar. The New game dialog turns them on for new survive games.

## 3. Phase by phase

| Phase | What it adds | Save version | Status |
|---|---|---|---|
| 0 | Doc fixes, ring-circuit test, oxygen sprites, seeded RNG, headless harness | 10 | Done |
| 1 | Ship log, alert cards, auto-pause, resource bar, explain chains | 11 | Done |
| 2 | Hull plating, open edges, vacuum rooms | 12 | Done |
| 3 | Machine condition, maintenance, broken machines, living cultures | 13 | Done |
| 4 | Injuries, healing, pain, sickbay treatment | 14 | Done |
| 5 | Decompression, crew fleeing, rescue of unconscious crew | 15 with 6 | Done |
| 6 | EVA suits, suit lockers, refills from the O₂ network | 15 | Done |
| 7 | Airlock doors, pressure pump, cycle, gas back to tanks | 16 | Done |
| 8 | Electrolyser, recycling, the O₂ network changes | 17 | Done |
| 9 | Event director, difficulty, five events, debug event menu | 18 | Done (fire added in 10) |
| 10 | Fire, extinguishing, sealed doors, emergency vent | 19 | Built and checked on screen |
| 11 | New game dialog, survive goal, win and loss, summary, full example ship | 20 | Built and checked on screen |
| 12 | Explain chains, hints, balance measurement, power rings, reduced motion, fixes | (no change) | Partly done; see section 5 |

Phases 5 and 6 were built together: after phase 5 alone, nobody could repair a vented room.

## 4. Changes made in phase 12, in detail

- **Explain chains:** every machine problem now has at least two lines of explanation. Specific chains cover the common ones (cooling loop, broken machine and its repair job, CO₂ and biomass shortfalls, ice, terminal offline, sealed rooms, full tanks).
- **Hints:** eight first-time cards (start, breach, vacuum, fire, broken machine, power, die-off, no free suit), one at a time, after a one-second delay. They don't pause the game. Seen hints are remembered in the browser.
- **Power shortage (kept on purpose):** the example ship draws more power at full activity than its 120 MW reactor gives. The grid sheds the lowest priorities first, and the suit locker is among them.
- **Power rings:** a bypass is laid around each cable whose loss would strand machines. A single cut now strands at most 4 machines; before, it stranded up to 37. Of 578 single cuts, 546 strand none.
- **Shed-load metric:** the report carries the load the grid sheds, so the balance harness can see power problems.
- **Director saving:** a costly event waits until the budget covers it. Before this, cheap events used up the budget and fire never happened in normal play.
- **Reactor dip:** 60 to 85 % output for 2 to 6 game hours (was 40 to 70 %).
- **Reduced motion:** when the system asks for it, the animations stand still.
- **Fixes:** sealed-door bars were drawn under the doors (now on top); the side panels showed the old game after New game (now fresh).
- **Balance tools:** `npm run balance` measures 20 seeds per difficulty and prints a table. `npm run balance:test` is a regression test for seeds 1–5. Neither is part of `npm test`.

## 5. Where SM6 stands

**Done and tested:** phases 0 to 11, and most of phase 12. The full suite passes: 270 unit tests and 2 harness tests, plus the typecheck and the build.

**Not done or not decided:**

1. **Balance against the survival targets.** With the current event rates and the power shortage kept, the Calm target (18 of 20 seeds with no deaths) is not met, the Normal target (mean at most 1.5 deaths) is not met, and Hard meets its numeric target only because every seed loses the whole crew. The most recent measurements are in [balance-log.md](balance-log.md). The conflict is that the spec wants 10 to 25 events in a 30-day Normal run, while the survival targets need fewer dangerous ones.
2. **The balance regression test** (`tests/balance/regression.test.ts`) fails on Normal for the same reason.
3. **The graphics checklist** (phase 12, §4.4) is not ticked. Every sprite and effect exists, but comparing them with the mockup needs a visual judgement that was not made.
4. **The two playtests** with people who haven't played the game. The template is `playtest-template.md`. None has been run.
5. **Reduced motion** is checked in code only, not in the browser.
6. **The super plan** (`../SM6_super_plan.md`) has not been brought up to date with the phase 11 and 12 outcomes.

**Decisions for you:**
- Whether the example ship gets more redundancy in its air system, or the survival targets change.
- Whether Normal keeps the spec's event count (and so is harder to survive), or uses fewer events.
- What Hard should feel like. Right now it wipes out every seed.
- Whether the budget values stay below the spec's, as now, or go back to the spec's values.

Nothing from SM6 is committed since `36752e7`.
