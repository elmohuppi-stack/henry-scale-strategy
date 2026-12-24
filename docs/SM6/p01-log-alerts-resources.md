# SM6 · Phase 1 · Ship log, alerts, map icons, resource bar

Branch: `sm6-p1-log`. Style and conventions: [00-style-guide.md](00-style-guide.md).

## 1. Goal and done-when

The game tells the player what happened, where, and why. Every later phase writes into the log built here.

**Done when:**
- Every breach, death, unconsciousness, broken cable and failed job appears in the log with the game time.
- Clicking an entry moves the camera to the place and selects it.
- Danger entries raise an alert card and (by default) pause the game.
- Rooms with a breach, no power or bad air show an icon on the map.
- The resource bar shows the day, power, O₂, CO₂, water, food, ice and crew, with trends.

## 2. Parameters

| Name | Value | Unit | Where |
|---|---|---|---|
| `LOG_MAX` | 500 | entries | `src/sim/log.ts` |
| `LOG_MERGE_S` | 30 | sim s | same text at the same place within this time is merged ("×2") |
| `ISSUE_LOG_COOLDOWN_S` | 30 | sim s | a machine's new failure is logged again only after this |
| `ALERT_MAX_VISIBLE` | 4 | cards | `src/ui/alerts.ts` |
| `TREND_WINDOW_S` | 2.5 | sim s (one game hour) | the resource bar compares with the value this long ago |
| `TREND_FLAT` | 0.01 | share | changes under 1 % show a flat trend |
| `RUNOUT_RED_DAYS` | 2 | game days | a stock with fewer days left turns red |
| `LOG_PANEL_W` | 320 (280 at ≤ 1280 px) | px | |
| `LOG_PANEL_H` | 200 (collapsed 34) | px | |
| `LOG_ROWS_RENDERED` | 150 | rows | newest rows drawn in the panel |
| `AUTOPAUSE_KEY` | `raumschiff-dreieck:autopause` | localStorage key | default `'1'` (on) |
| `LOGOPEN_KEY` | `raumschiff-dreieck:logopen` | localStorage key | default `'1'` (open) |

## 3. Data and save format

`src/sim/log.ts` (new):

```ts
export type LogCat = 'event' | 'damage' | 'crew' | 'death' | 'job' | 'system' | 'day';
export type LogSev = 'info' | 'warn' | 'danger';
export interface LogEntry {
  id: number;          // increasing
  t: number;           // sim.time in seconds
  cat: LogCat;
  sev: LogSev;
  title: string;       // short, ≤ 40 characters, used by alert cards: "Hull breach"
  text: string;        // full sentence(s): "A breach opened in the Laboratory. Air is escaping."
  cell?: string;       // where it happened (triangle)
  crew?: number;       // crew id
  anchor?: string;     // machine anchor
  count: number;       // 1, or more when merged
}
export function addLog(log: LogEntry[], e: Omit<LogEntry, 'id' | 'count'>, now: number): LogEntry;
```

- **Merging:** `addLog` merges with the newest entry that has the same `text` and `cell`, if its `t` is within `LOG_MERGE_S`. It then increases `count` and updates `t` instead of adding a new entry.
- The log is capped at `LOG_MAX`; the oldest entries are dropped.
- **Saved** with the crew roster: `CrewRoster.log: LogEntry[]` and `CrewRoster.logNext: number`.
- `SHIP_VERSION` 10 → 11. Older saves load with an empty log.
- `SimState` gets `log` as a reference to `roster.log`, so the simulation writes into the roster directly.

**Report** gets new fields for the resource bar:
- `o2Stored`, `o2Capacity`, `co2Stored`, `co2Capacity`: sums over the tanks.
- `crewTotal`: alive + dead, from the roster.
- `logRev`: increases whenever the log changes, so the UI redraws only then.

## 4. Rules, step by step

### 4.1 Who writes what

All writers call `addLog(sim.log, …, sim.time)`. The exact texts are in §7.

1. **Breach created** (today `breachRandom`; from phase 9 the event): one entry per breach, place = the edge's inside triangle.
2. **Breach repaired** (repair job finished on a breach cell).
3. **Cable cut** (`cutRandomCable`, the cut tool, later events) and **cable repaired**.
4. **Crew state changes** in `stepCrew`, detected by comparing the state before and after the step:
   - awake → unconscious
   - unconscious → awake
   - alive → dead (category `death`, danger). The cause is the condition that reached 1, or the vital part destroyed.
5. **Condition stages:** when a condition crosses 0.5 upward, log once per crossing. Covers suffocation, poisoning, fever, malnourished and dehydrated.
6. **Failed jobs:** every text in today's `notes` from `finishStage` and the order code ("Build of … failed …", "Relocation waits …"). Category `job`, warn.
7. **Machine issues:** when a machine's issue appears or changes level to `fail`, write a warning. Then wait `ISSUE_LOG_COOLDOWN_S` before logging that machine again. Issue level `warn` is **not** logged, because it is shown in the Problems view and room icons instead.
8. **Day start:** at each new day, one entry `cat: 'day'`, info, with text "Day N begins." It is shown as a divider row (see §6.2), not a normal row.
9. **Ship warnings** that `stepSim` puts in `warnings`: logged only when a warning **first appears**. They are tracked by text from step to step, and a warning that disappears and comes back is logged again.

### 4.2 Alerts

- Every new entry with `sev: 'danger'` (not a merge) creates an **alert card**.
- **Auto-pause:** if the setting is on and the game is running, pause when a danger card appears. Shift-clicking the setting's checkbox has no special meaning; it is a plain checkbox (§6.3).
- Cards stay until closed. Closing a card doesn't delete the log entry.
- At most `ALERT_MAX_VISIBLE` cards are shown; the newest is at the bottom. With more, a line "+N more" opens the log filtered to Danger.

### 4.3 Explaining causes

`src/sim/explain.ts` (new): `explain(ship, sim, report, anchor): string[]` returns the issue text, then up to 2 more cause steps.

| Machine issue | Next step | Next step |
|---|---|---|
| Algae tank: missing water | "Drinking water is 0 L." | If no ice melter is running: "No ice melter is running." Else if ice is 0: "The hangar has no ice: grab an ice chunk." |
| O₂ outlet: no O₂ in storage | "O₂ tanks: 0 of N." | "No algae tank is filling them: the O₂ intake needs an air pump." (or whatever the intake's issue is) |
| Any machine: no power | "Power: supply X MW, demand Y MW." if supply < demand, else "Not connected to a power source: check the cables." | If a cable is cut: "N cable(s) cut." |
| Vent: not connected to a powered air pump | The air pump's own issue, if a pump is on that network | — |

- The **log** entry for a machine failure (§4.1.7) uses the first two lines joined with a space.
- The **status line** tooltip uses all of them.

### 4.4 Room icons (map)

Computed each time the report changes, per room:
- **`breach`** (danger): the room has a breach.
- **`noPower`** (warn): a machine in the room should run but is in `unpowered`.
- **`badAir`** (warn): O₂ < `O2_SUFFOCATE`, or CO₂ > `CO2_SUFFOCATE`, or O₂ > `O2_SAFE_MAX`.

Later phases add `vacuum`, `fire` and `broken`. Drawing follows style guide §8.

### 4.5 Resource bar values

| Item | Value shown | Trend from | Red when | Click |
|---|---|---|---|---|
| Day | `Day 3, 14:20` | — | — | — |
| Power | `supply / demand MW` | supply − demand | supply < demand | Power view |
| O₂ | `stored / capacity` (thin-space thousands) and the ship average `21.0 kPa` as small text | stored | stored = 0 or avg O₂ < `O2_TARGET_MIN` | Air view |
| CO₂ | `stored / capacity`, avg kPa small | stored | avg CO₂ > `CO2_SAFE_MAX` | CO₂ view |
| Water | `L` and days left | water | `waterDays < RUNOUT_RED_DAYS` | Water view |
| Food | units and days left | food | `foodDays < RUNOUT_RED_DAYS` | — |
| Ice | `L` | ice | ice = 0 and water days < 5 | — |
| Crew | `alive / total` | — | alive < total | Selects the first living crew member (opens the crew panel) |

- **Trend:** compare the value now with the value `TREND_WINDOW_S` ago, kept in a small ring buffer in `main.ts`, sampled each time the report is built.
  - **↑** if it rose by more than `TREND_FLAT` of max(1, |old|).
  - **↓** if it fell by that much.
  - Otherwise **→**.

## 5. Edge cases

| Situation | Behaviour |
|---|---|
| Several crew die in the same step | One entry and one alert card each |
| An entry's place no longer exists (floor removed) | "Jump" centres on the last known world point and selects nothing. The entry stays. |
| An entry's crew member is dead | Jump goes to the corpse if it exists, else to the place |
| The game is paused and the player causes something (debug breach) | It is logged and alerted. Auto-pause has nothing to do. |
| Undo / redo | Doesn't touch the log (the roster is kept across undo, as today) |
| New ship or Example ship | Empty log (new roster) |
| Import | Keeps the imported save's log |
| Preview report while paused (`previewReport`) | Must not write into the real log: the preview runs on a copied log array, and its entries are thrown away |

## 6. Interface

### 6.1 Resource bar (`#resbar`, new element under `#topbar`)

**Placement:** style guide §5. It is a `.panel` with `display: flex`, gap `space-7` (16 px), padding 5 × 14 px, height 32 px.

**Each item:**
- A 10 × 10 px swatch in its `--res-*` colour (radius 2).
- The value in Base and tabular figures, the unit and extra text in Small `--dim`, then the trend arrow (11 px, `--dim`; `--warn` when ↓ on a stock that is red).
- The whole item turns `--danger` text when red.
- Hover shows a `title` tooltip with the full explanation, for example *"Water: 120 L. Using 18 L per day: about 6.7 days left. Ice in the hangar: 40 L."*
- The cursor is a pointer on items that can be clicked.

**Order, left to right:** Day · Power · O₂ · CO₂ · Water · Food · Ice · Crew.

The Day item is in Title style (15 px, 600), with a 1 px `--line` separator after it.

### 6.2 Ship log panel (`#log`, new)

**Placement:** left 10, bottom 10, `LOG_PANEL_W` × `LOG_PANEL_H`. It is a `.panel` with no padding; its parts pad themselves.

**Header** (34 px high, padding 0 × 10, bottom border 1 px `--line` when open):
- h3 "Ship log" on the left.
- **Filter chips:** All · Danger · Warnings · Crew · Events.
  - Small text, padding 1 × 7, radius 10, border 1 px `--line`. The chosen chip uses the **On** button style.
  - Filters: Danger = `sev === 'danger'`; Warnings = `sev !== 'info'`; Crew = `cat` is `crew` or `death`; Events = `cat` is `event` or `damage`.
- An icon button with `chevronDown` / `chevronUp` on the right to collapse or open the panel. The state is stored in `LOGOPEN_KEY`.

**List** (scrolls, newest on top):
- Each **row** is a 2-column grid: 78 px time column, then the text. Padding 4 × 10. Bottom border 1 px `--line-soft`.
  - **Time:** Small, `--dim`, tabular. Format `D3 14:20` (short form; the full form goes in the title attribute).
  - **Text:** Small, `--txt`. Starts with a 6 px severity dot (`--info`, `--warn` or `--danger`) with a 6 px gap. A count above 1 shows as ` ×N` in `--dim`.
  - Hover: background `--panel-raised`. The cursor is a pointer if the entry has a place.
  - **Click:** camera jump (400 ms, style guide §6) to the place, at least zoom 24 px per square, and select the crew member, the machine or the room (in that order of what exists).
- **Day row:** centred, Tiny, uppercase, `--dim`, with 1 px `--line` lines on both sides. Text "Day 4".
- **Empty state:** "Nothing has happened yet." in Small `--dim`, centred, 24 px padding.

When the panel is open, the tools panel's `max-height` becomes `calc(100vh − var(--top) − LOG_PANEL_H − 30px)`.

### 6.3 Alerts stack (`#alerts`, new)

**Placement:** right 10, bottom 10, width 280. It is a column; cards are 8 px apart and the newest is at the bottom. The info panel's `max-height` shrinks by the stack's height + 10 px, using a `ResizeObserver`.

**Card** (style guide §3, a 4 px left border in the severity colour):
- **Row 1:** the `alert` icon (16 px, severity colour), the **title** (Base, 600), then the time on the right (Small, `--dim`).
- **Row 2:** the text (Small, `--txt`, up to 3 lines, cut with an ellipsis; the full text goes in the title attribute).
- **Row 3, right-aligned:**
  - a "Jump" button (icon button with `jump` + the text "Jump"), only when the entry has a place
  - a `close` icon button.

**Animation:** as in style guide §6.

**Below the stack:** a single row, Small `--dim`:
- A checkbox "Pause on danger" bound to `AUTOPAUSE_KEY`.
- With hidden cards, a link-styled button "+N more" (`--acc`, no border) that opens the log, sets the Danger filter and scrolls to the top.

### 6.4 Map icons

Style guide §8. **Clicking** a room icon selects that room, the same as a click with the Select tool on the room.

### 6.5 Status line

When the pointer is over a machine with an issue, the status line shows the first line of `explain`. Its `title` attribute holds the whole chain.

### 6.6 Help window

Add a row to the controls table: "Ship log entry · Click: jump to the place".

## 7. Log entries (exact text)

`{room}` is the room type (for example "Laboratory", or "Empty room" for an untyped room). `{name}` is the crew name. `{machine}` is `MACHINES[type].name`. The time comes from the entry.

| When | sev | cat | title | text |
|---|---|---|---|---|
| Breach created | danger | damage | Hull breach | A breach opened in the {room}. Air is escaping. |
| Breach repaired | info | job | Breach sealed | {name} sealed the breach in the {room}. |
| Cable cut | warn | damage | Cable cut | A cable was cut in the {room}. Machines behind it may lose power. |
| Cable repaired | info | job | Cable repaired | {name} repaired a cable in the {room}. |
| Unconscious | danger | crew | {name} collapsed | {name} lost consciousness in the {room}: {cause}. |
| Woke up | info | crew | {name} woke up | {name} is conscious again. |
| Died | danger | death | {name} died | {name} died in the {room}: {cause}. |
| Condition stage | warn | crew | {name}: {condition} | {name} is {condition text}. |
| Job failed | warn | job | Job failed | (the note's text, unchanged) |
| Machine failure | warn | system | {machine} | (`explain` lines 1–2, joined) |
| Ship warning first seen | warn | system | Warning | (the warning text, unchanged) |
| Day start | info | day | Day {n} | Day {n} begins. |

**Causes** (`{cause}`): "suffocation", "oxygen poisoning", "fever", "starvation", "dehydration", "exhaustion" (passed out from no rest), or "{part} destroyed".

**Condition texts** (`{condition text}`):
- suffocating
- suffering from oxygen poisoning
- feverish
- starving
- dehydrated

## 8. Files

- `src/sim/log.ts` (new), `src/sim/explain.ts` (new)
- `src/sim/world.ts` (writers, report fields, warnings first-seen), `src/sim/crew.ts` (state and stage changes), `src/sim/jobs.ts` and `src/sim/orders.ts` (notes go to the log), `src/sim/ship.ts` (save v11)
- `src/ui/icons.ts` (new), `src/ui/format.ts` (new: `formatTime`, `formatDays`, `formatNum`), `src/ui/alerts.ts` (new), `src/ui/logPanel.ts` (new), `src/ui/resourceBar.ts` (new)
- `index.html` (`#resbar`, `#log`, `#alerts`), `src/style.css` (tokens from the style guide, new panels)
- `src/main.ts` (wiring, camera jump, auto-pause, `placePanels`)
- `src/view/renderer.ts` (room icons)
- `tests/log.test.ts`, `tests/explain.test.ts` (new)

## 9. Acceptance checks

1. **Unit:**
   - `addLog` merges identical entries within 30 s and increases the count.
   - It caps at 500.
   - It keeps ids increasing.
2. **Unit:** a crew member dying writes exactly one `death` entry with the right cause.
3. **Unit:** `explain` for an algae tank with no water and no ice returns three lines as in §4.3.
4. **Harness:** `runShip()` → `log` has 30 "Day N begins." entries and no danger entries (no events yet).
5. **Manual:**
   - Press the debug breach. A card "Hull breach" appears, the game pauses (setting on), and the log shows the entry.
   - Clicking it moves the camera to the room and selects it.
   - The room shows the breach icon.
6. **Manual:** with the setting off, the game keeps running on a danger alert.
7. **Manual:** at a 900 px wide window, the log starts collapsed, the resource bar has no arrows, and nothing overlaps.
8. **Save:** save with log entries, reload: the log is the same. A v10 save loads with an empty log.

## 10. Defaults chosen

- Auto-pause on danger is **on** by default.
- Danger alerts stay until closed. Warnings don't make cards.
- Ship log bottom left (as in the mockup); alerts bottom right.
- Day start shown as a divider, not as an entry.
- Short time format `D3 14:20` in the list, full format in tooltips.

## Implementation notes (as built)

Where the build differs from the spec above, and why:

- **Repairs without a name:** the "Breach sealed" and "Cable repaired" entries do not name the crew member. They come from a diff of breaches and cut cables between steps (`recordChanges`), so they cover every cause without a hook in each job.
- **No `logNext`:** entry ids are taken from the last entry, so they still increase after the oldest entries are dropped.
- **Explanations:** the O₂ outlet and vent cases use the existing issue texts ("No O2 in storage", "not connected to a powered air pump"). The second line for an unpowered vent names the pump's own issue when there is one.
- **Status line tooltip** shows the explanation (§6.5). The Info panel does not repeat it.
- **Built later:** clicking a room icon on the map selects the room (`roomIconAt`). The cause text "{part} destroyed" is used (`causeOf`). Only `logNext` is left out: log ids come from the newest entry, which is enough.
- **Small text in the resource bar** (the average kPa and the days left) is hidden below 1400 px wide, so the bar fits on one line. The tooltip still shows it.
- **Saves:** the log is saved with the crew (version 11). Simulation progress is saved only on build edits (as before), so a debug breach made after the last save is not in a reloaded game.
- **Timing:** the test timeout is 30 s and the 30-day harness budget is 30 s (was 15 s), because the same run took about 17 s under load. The committed version takes about 10% less per step.
