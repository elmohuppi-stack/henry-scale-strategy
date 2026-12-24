# SM6: detailed specs

These are the step-by-step specs behind [../SM6_super_plan.md](../SM6_super_plan.md). Each phase file has the same 10 sections:
1. goal and done-when
2. parameters
3. data and save format
4. rules
5. edge cases
6. interface
7. log entries
8. files
9. acceptance checks
10. defaults chosen

Section 10 lists the taste decisions I made without asking. Review those first.

| # | File | What it adds | Save version | Branch |
|---|---|---|---|---|
| | [00-style-guide.md](00-style-guide.md) | Colours, type, spacing, panels, icons, screen layout, motion, text formats, sim conventions | | |
| 0 | [p00-housekeeping.md](p00-housekeeping.md) | Doc fixes, ring-circuit test, oxygen sprites, seeded RNG, headless harness | 10 | `sm6-p0-housekeeping` |
| 1 | [p01-log-alerts-resources.md](p01-log-alerts-resources.md) | Ship log, alert cards, auto-pause, resource bar, explain chains | 11 | `sm6-p1-log` |
| 2 | [p02-hull-and-exposure.md](p02-hull-and-exposure.md) | Hull plating, open edges, vacuum rooms | 12 | `sm6-p2-hull` |
| 3 | [p03-machine-condition.md](p03-machine-condition.md) | Wear, maintenance, broken machines, living cultures | 13 | `sm6-p3-condition` |
| 4 | [p04-injuries-and-healing.md](p04-injuries-and-healing.md) | Injury causes, healing, pain, sickbay treatment | 14 | `sm6-p4-injuries` |
| 5 | [p05-vacuum-and-crew.md](p05-vacuum-and-crew.md) | Decompression, path rules, fleeing, door gulps, rescue | (with 6) | `sm6-p5-vacuum-suits` |
| 6 | [p06-eva-suits.md](p06-eva-suits.md) | EVA suits, suit lockers, refills from the O₂ network | 15 | same branch as 5 |
| 7 | [p07-airlocks.md](p07-airlocks.md) | Airlock doors, cycle, gas back to tanks, jettison | 16 | `sm6-p7-airlocks` |
| 8 | [p08-electrolysis.md](p08-electrolysis.md) | Electrolyser: water → O₂ | 17 | `sm6-p8-electrolysis` |
| 9 | [p09-event-director.md](p09-event-director.md) | Director, difficulty, 5 events, debug event menu | 18 | `sm6-p9-events` |
| 10 | [p10-fire.md](p10-fire.md) | Fire, extinguishing, sealing doors, emergency vent | 19 | `sm6-p10-fire` |
| 11 | [p11-sandbox-scenario.md](p11-sandbox-scenario.md) | New-game dialog, survive 30 days, win/loss, summary, full example ship | 20 | `sm6-p11-sandbox` |
| 12 | [p12-polish-and-playtest.md](p12-polish-and-playtest.md) | Complete explain chains, hints, balance targets, graphics checklist, stranger test | | `sm6-p12-polish` |

**Order:** strictly top to bottom, with one exception: **5 and 6 land together**. After phase 5 alone, nobody could repair a vented room.

**Look:** the specs use the existing dark panel and cyan accent look. A different look (for example brass and hexagons) is a change to the tokens in the style guide §1, not to the specs.

**Numbers:** every number is a named constant, so tuning means changing one line. Balance changes are recorded in `balance-log.md` (created in phase 12).

## Status (as built)

Status after the completion pass. "Sim" is the simulation and its tests; "UI" is the panels, tools and map marks. The spec's "As built" sections (p05 to p09) have the details and the deviations.

| # | Sim | UI | Still open |
|---|---|---|---|
| 0 | done | done | nothing (the harness budget is 30 s in code, the spec asks 15 s; see balance-log) |
| 1 | done | done | nothing (`logNext` is left out on purpose: log ids come from the newest entry) |
| 2 | done | done | nothing (removing plating was a bug: the tool did not set the remove flag, and free lines on hull tools went to walls; both fixed and checked in the browser) |
| 3 | done | done | nothing (broken and dead sprite looks, sparks, red and maintenance badges) |
| 4 | done | done | nothing |
| 5 | done | done | nothing |
| 6 | done | done | nothing (refill from the O2 tanks, the refill action, the suit return before sleep, sheltering when no locker slot is free) |
| 7 | done | done | the example ship has no airlock; the spec places that in phase 11 |
| 8 | done | done | nothing ("Electrolyser → Recycling" checked in the browser) |
| 9 | done | done | the fire event, which is phase 10 |
| 10 | built and tested; the on-screen check of the flames is still to do | | fire, extinguishing, sealed doors, emergency vent |
| 11 | built and tested; the on-screen check of the dialog and summary is still to do | | new-game dialog, run goal and summary, the hangar airlock, the suit locker, the example ship's vent |
| 12 | partly built: explain chains, hints, balance script; balance tuning and the two playtests are open | | see [balance-log.md](balance-log.md) and [playtest-template.md](playtest-template.md) |

**Checks:** typecheck clean, build passes, the full suite passes (bulk tests, then the 2 harness tests on their own). Browser checks this pass: hull plating removal (the crew removes it and the room loses air), the electrolyser in the build menu, the breach particles on a meteor event. The reactor glow sits under the left panel in the example view, so its flicker is checked by code and tests only.

**Dev-only hook:** `window.__scale` (in `src/main.ts`, only when `import.meta.env.DEV`) exposes the ship, the sim, the tool setter, and screen positions for browser checks. It is not in the built game.

**Decisions left for the user:** the director budgets (1/4 of spec), the electrolyser power (6 MW, priority 4), the suffocation rate, and the example ship's power budget (the reactor gives 120 MW; its machines draw more at full activity, so the grid sheds the lowest priorities, the suit locker among them; kept on purpose). See [balance-log.md](balance-log.md).
