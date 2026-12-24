# SM6 · Phase 11 · Sandbox scenario: survive 30 days

Branch: `sm6-p11-sandbox`. Style and conventions: [00-style-guide.md](00-style-guide.md).

## 1. Goal and done-when

A run has a start, a goal and an end:
- **New game** sets the ship, difficulty and seed.
- The goal is **survive 30 days**.
- **Win** at the start of day 31; **lose** when everyone is dead.
- A **summary** retells the run.

**Done when:**
1. "New game" opens the dialog, and starting a game resets the simulation with the chosen options.
2. The resource bar shows the goal.
3. Reaching day 31 shows the win screen with the summary. Losing all crew shows the loss screen.
4. "Keep playing" after a win continues with events.
5. The example ship has the full SM6 kit: plated hull, hangar airlock with a hull door, suit locker, electrolyser, an emergency vent.

## 2. Parameters

| Name | Value | Unit | Where |
|---|---|---|---|
| `GOAL_DAYS` | 30 | game days | `scenario.ts` |
| `NEW_GAME_W` | 480 | px | modal width |
| `SUMMARY_W` | 560 | px | modal width |
| `SUMMARY_TOP_LOG` | 10 | entries | "Key moments" |
| `LASTGAME_KEY` | `raumschiff-dreieck:newgame` | localStorage key | the last dialog choices |

## 3. Data and save format

**Roster** (saved), `scenario`:

```ts
interface ScenarioState {
  mode: 'survive' | 'build';      // build = no goal, no events (the free sandbox, today's game)
  goalDays: number;               // 30
  seed: number;
  startedAt: number;              // sim time (0)
  result: null | { kind: 'won' | 'lost'; day: number; t: number };
  continued: boolean;             // true after "Keep playing"
  stats: {                        // filled as the run goes
    breachesRepaired: number; firesOut: number; eventsByKind: Record<string, number>;
    minO2Stored: number; minWater: number; minFood: number; deaths: { name: string; day: number; cause: string }[];
  };
}
```

- `SHIP_VERSION` 19 → 20.
- **Old saves** load as `mode: 'build'`, with the director disabled. They behave exactly like before SM6.

**Example ship** (`defaultShip.ts`), additions over phases 6–10:
1. **Hangar airlock:** a 3 × 3-square room cut from the hangar (H) at its outer wall.
   - One airlock door to the hangar, one airlock door on the outer hull.
   - The existing pressure pump (`schleuse`) moved into it, piped to both networks.
2. **Suit locker** (phase 6) in the hangar, next to the airlock.
3. **Electrolyser** (phase 8) in the Recycling room.
4. **One emergency vent** in the Laboratory, against the outer hull. It is the test room for venting, and the lab is the least vital room.
5. Everything plated (phase 2), with today's machines.

The layout must keep all rooms reachable through doors. Test: `rooms().every(r => r.doors.length > 0)` and a path from the bunks to every room.

## 4. Rules, step by step

### 4.1 New game

1. The top bar's **"New"** button opens the **New game** dialog instead of `confirm()`.
   - "Example ship" keeps loading the example **in build mode** (unchanged).
2. The dialog choices:
   - Ship: Example ship / Current ship / Empty ship
   - Mode: Survive 30 days / Free build
   - Difficulty: Calm / Normal / Hard (only for Survive)
   - Seed: a number, random by default, with a "🎲" icon button to re-roll.
3. **Start:**
   1. Build the ship:
      - Example: `createDefaultShip()`.
      - Current: a deep copy of the current ship **without** its roster: a new crew, and plans and orders cleared.
      - Empty: `new Ship()`.
   2. `createSim(ship, seeded(seed))`. A new roster with the crew.
   3. `roster.scenario = { mode, goalDays: GOAL_DAYS, seed, startedAt: 0, result: null, continued: false, stats: … }`.
   4. `roster.director = { difficulty, enabled: mode === 'survive', … }`.
   5. Clear undo and redo. The new game can't be undone into the old one; the dialog says so.
   6. Center the camera. Paused at 1×.
   7. Store the choices in `LASTGAME_KEY`. The next dialog starts with them.
4. **"Empty ship" with Survive:** allowed, but the dialog shows a warning: "An empty ship has no air or crew quarters: the crew will not survive without building first." The goal timer starts at once.

### 4.2 During a run (`scenario.ts`, step 12 of the step order)

1. **Stats:** keep the minimums (`minO2Stored`, `minWater`, `minFood`), count events (from `director.history`), count repaired breaches (repair finish hook), count fires out (fire hook), and record deaths (death hook).
2. **Win:** if `mode === 'survive'`, `result === null`, and `time ≥ goalDays × DAY_SECONDS` (the start of day 31):
   - `result = { kind: 'won', day: 31, t: time }`
   - pause
   - log (§7)
   - show the summary.
3. **Loss:** if `result === null` and no crew member is alive:
   - `result = { kind: 'lost', day, t }`
   - pause
   - log
   - show the summary.
4. **After a result:** nothing more is checked. A loss stays a loss: the game can still be looked at but not resumed. The speed buttons are disabled, with the tooltip "The crew is gone. Start a new game."

### 4.3 Keep playing

On the win screen, **"Keep playing"** sets `continued = true`, closes the summary, and leaves the game paused. The director keeps running, and the resource bar's goal item shows "Goal reached ✓".

## 5. Edge cases

| Situation | Behaviour |
|---|---|
| The last crew member dies on the same step day 31 starts | **Loss** wins the tie: the loss is checked before the win |
| Undo after a result | Undo changes the build, not the roster (existing rule). The result stays. |
| Import of a save with a running scenario | It continues with its scenario and director state |
| "Current ship" with no floor | Same as Empty |
| Switching mode in a running game | Not possible. Only a new game sets the mode. |

## 6. Interface

### 6.1 New game dialog (modal, style guide §5)

- **Size:** `NEW_GAME_W` wide, padding `space-8` (24 px), `--panel-solid`, radius 6, border 1 px `--line`.
- **Title:** "New game" (Big title).
- **Sections,** each with an h3 heading and `space-6` between sections:
  1. **Ship:** three option cards side by side (each 136 × 72 px, radius 6, border 1 px `--line`; the chosen one: border 2 px `--acc` and a `--panel-raised` background). Each has a small line drawing of the ship (the rendered map, if available, scaled to 120 × 40) and its name.
  2. **Goal:** two radio rows.
     - "Survive 30 days: events happen; keep everyone alive"
     - "Free build: no goal, no events".
  3. **Difficulty:** a segmented control of three buttons (On style for the chosen one). The description under it, in Small `--dim`, changes:
     - **Calm:** "Fewer and smaller events. Good for learning."
     - **Normal:** "The intended challenge."
     - **Hard:** "Frequent events. Mistakes cost lives."
     - The control is disabled for Free build.
  4. **Seed:** a number input 120 px wide, plus the re-roll icon button.
- **Footer, right-aligned:** "Cancel" (normal button) and **"Start"** (the On style: `--on-bg`, 600). Under the buttons, in Small `--dim`: "This replaces the current game. It cannot be undone."
- **Keys:** Esc = Cancel, Enter = Start.

### 6.2 Resource bar

**Survive mode:** the Day item becomes "Day 12 / 30" with a 60 px progress bar under the text (track style, fill `--acc`).
- After a win: "Day 34 · goal reached ✓" in `--ok`.
- After a loss: "Day 17 · lost" in `--danger`.
- Build mode: unchanged ("Day 12, 06:20").

### 6.3 Summary (win and loss) (modal)

- **Size:** `SUMMARY_W` wide, padding 24 px.
- **Title:**
  - Win: "The ship held." (Big title, `--ok`).
  - Loss: "The ship is silent." (Big title, `--danger`).
- **Subtitle:** "{Difficulty} · seed {seed} · {days} days" (Small, `--dim`).
- **Stat grid,** 3 columns, each cell a label (Small `--dim`) over a value (Title):
  - Crew survived `7 / 9`
  - Events `18`
  - Breaches sealed `6`
  - Fires put out `2`
  - Lowest O₂ stock `640`
  - Lowest water `42 L`
- **"Lost crew"** list, only if there were deaths: "Name · day 12 · suffocation", one per line.
- **"Key moments":** the `SUMMARY_TOP_LOG` most important log entries:
  - all `death` entries
  - then `danger` entries by time
  - then `warn` entries of `cat: 'event'`
  - up to 10, sorted by time.
  - Each row: time and text, as in the log list.
- **Buttons:**
  - Win: "Keep playing", "New game".
  - Loss: "Look around" (closes the modal), "New game".
- The modal can't be closed with Esc on a loss, so it isn't missed. "Look around" closes it.

## 7. Log entries

| When | sev | cat | title | text |
|---|---|---|---|---|
| Game start | info | system | New game | Survive {n} days on {difficulty}. Seed {seed}. |
| Win | info | event | Goal reached | The ship held for {n} days. {alive} of {total} crew survived. |
| Loss | danger | death | All crew lost | The last of the crew died on day {d}. |

## 8. Files

- `src/sim/scenario.ts` (new), `src/sim/ship.ts` (save v20), `src/sim/world.ts` (call, hooks)
- `src/sim/defaultShip.ts` (airlock, locker, electrolyser, vent)
- `src/ui/newGame.ts` (new), `src/ui/summary.ts` (new), `src/ui/resourceBar.ts` (goal item)
- `src/main.ts` (New button, wiring, disabled speed after a loss), `index.html`, `src/style.css` (modal styles)
- `tests/scenario.test.ts` (new), `tests/defaultShip.test.ts` (new or extended)

## 9. Acceptance checks

1. **Unit:** a survive run where `time` passes `30 × DAY_SECONDS` sets `won` once, and pauses (the pause flag is a returned signal for `main.ts`).
2. **Unit:** killing all crew sets `lost`. When both happen in the same step, `lost` is set.
3. **Unit:** the new example ship has an airlock room by the phase 7 rules, a locker, an electrolyser and an emergency vent against the hull. Every room is reachable.
4. **Unit:** old saves load as build mode with the director disabled.
5. **Harness:** the full example ship on Calm, 30 days, seeds 1–10: 0 deaths in at least 9 (as phase 9, now with the full kit).
6. **Manual:**
   - New game → Survive, Normal, seed 7. Play to day 31 at 15×. The summary appears with plausible stats and key moments. Keep playing continues.
   - Then a new game on Hard where you ignore everything: eventually the loss screen.

## 10. Defaults chosen

- Survive 30 days is the goal. "Nobody died" is shown in the summary (crew survived x / y), not required.
- A loss is final for that run, so there is no reloading out of it inside the game. Saves are still separate files.
- The example ship gets the full SM6 kit, so a new player sees every system.
- "Free build" keeps today's way of playing available.

## 11. As built

- `src/sim/scenario.ts`: the survive and build modes, the win at the start of day 31, the loss when no crew is alive (checked first), stats (breaches sealed, fires out, lowest stocks, deaths). Saved in the roster as `scenario`; save version 20. Saves without one load as build mode.
- `src/ui/newGame.ts`: the New game dialog (ship, goal, difficulty, seed, last choices remembered). The ship-picture on each option is not drawn: the option shows its name and a line of text.
- `src/ui/summary.ts`: the win and loss summary (stats grid, lost crew, key moments). "Keep playing" continues the run; a loss locks the speed controls.
- The resource bar shows "Day N / 30" with a goal bar in survive runs.
- Example ship: a 3 × 3 hangar airlock (room K) cut from the hangar, with an inner airlock door to the hangar and an outer one on the hull, and the pump in it. The suit locker stands in the hangar, not in front of the inner door. The emergency vent stands against the hull in the laboratory. The airlock room has no vents of its own: the pump sets its pressure when it cycles.
- The pump is not on the gas-network lists: the airlock cycle takes gas from the tanks directly (as the phase 7 notes say), so no pipe is needed.
- Machine failures are logged when they start, and again at most once per game day while they last. Shedding warnings flickered and flooded the log before.
- Tests: `tests/scenario.test.ts` (win, loss, tie, build mode, old saves, the example ship's airlock, locker, vent, and reachability). Locker tests power only the locker (see balance-log.md on the power budget).
- Browser check (dev server): the New game dialog opens with its ship, goal, difficulty and seed options; starting a game sets the panels to the new ship at once (a stale "0 alive" was fixed in phase 12). The win summary "The ship held." shows at day 31 with its stats; the loss summary "The ship is silent." lists each lost crew member with the cause.
