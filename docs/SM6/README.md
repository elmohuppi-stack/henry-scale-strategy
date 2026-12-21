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
