# SM6 · 00 · Style guide and conventions

Every SM6 spec refers to this file. A spec never repeats a colour, size or rule that is defined here. It names the token instead, for example `--warn` or `space-3`.

**Basis:** the current game (`src/style.css`) and the mockup (`mockups/ship-topdown.html`). Where they already agree, that is the rule. New tokens extend the same look: dark, slightly see-through panels, thin light borders, one cyan accent.

**Changing the look:** every colour is a CSS variable in `:root`. A different look, for example brass on matte dark grey, is a change to this file and `:root`. Nothing in the specs has to change.

---

## 1. Colour tokens

All UI colours come from these variables in `src/style.css`. **New** marks the ones SM6 adds.

| Token | Value | Use |
|---|---|---|
| `--bg` | `#05070b` | Page background behind the canvas |
| `--panel` | `rgba(14,18,24,.90)` | Panel background |
| `--panel-solid` (new) | `#0e1218` | Modal background, cards that must not show the map through |
| `--panel-raised` (new) | `rgba(28,34,42,.95)` | Hovered list rows, alert cards |
| `--line` | `rgba(140,160,180,.25)` | Panel borders, separators |
| `--line-soft` (new) | `rgba(140,160,180,.12)` | Table row lines |
| `--txt` | `#d6dde4` | Main text |
| `--dim` | `#8b97a3` | Secondary text, headings, units |
| `--acc` | `#4fd1ff` | Accent: selection, links, focus ring, progress bars |
| `--on-bg` | `#e8eef4` | Background of an active ("on") button |
| `--on-txt` | `#0b1015` | Text on an active button |
| `--info` (new) | `#8fd3ff` | Info severity |
| `--ok` (new) | `#7fe0a0` | Good state ("✓ All rooms reachable") |
| `--warn` (new, same as today's `.warn`) | `#ffb86b` | Warning severity |
| `--danger` (new) | `#ff5d5d` | Danger severity, destructive buttons |
| `--res-power` (new) | `#ffd24d` | Power (same as the cable colour) |
| `--res-o2` (new) | `#7fe6ff` | O₂ (same as the O₂ pipe colour) |
| `--res-co2` (new) | `#c7b6ff` | CO₂ (same as the CO₂ pipe colour) |
| `--res-water` (new) | `#8fd3ff` | Water |
| `--res-food` (new) | `#c8f06a` | Food |
| `--res-ice` (new) | `#bfe9ff` | Ice |
| `--res-crew` (new) | `#d7b6ff` | Crew |
| `--fire` (new) | `#ff8a3d` | Fire icons and flames (same as the engine accent) |
| `--vacuum` (new) | `#5a6b85` | Vacuum icons and tint |

**Severity always uses the same three colours:**
- **Info:** `--info`
- **Warning:** `--warn`
- **Danger:** `--danger`

**Contrast:** text colours on `--panel` must keep a contrast of at least 4.5 : 1 against `#0e1218`. `--dim` is the darkest text colour allowed.

## 2. Type

| Style | Font | Size / line | Weight | Extra |
|---|---|---|---|---|
| Base | `ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif` | 13 px / 1.4 | 400 | |
| Small | same | 12 px / 1.35 | 400 | |
| Tiny | same | 11 px / 1.3 | 400 | Map labels, kbd hints |
| Heading (h3) | same | 11 px | 600 | Uppercase, letter-spacing .08em, `--dim` |
| Title | same | 15 px | 600 | Names in panels |
| Big title | same | 22 px / 1.2 | 600 | Modals (new game, summary) |
| Numbers | same | inherit | inherit | `font-variant-numeric: tabular-nums` wherever numbers change |
| Keys | `ui-monospace, monospace` | 11 px | 400 | `<kbd>` hints, `--dim` |

## 3. Spacing, size and shape

- **Spacing scale:** `space-1` 2 px, `space-2` 4 px, `space-3` 6 px, `space-4` 8 px, `space-5` 10 px, `space-6` 12 px, `space-7` 16 px, `space-8` 24 px.
- **Screen margin:** panels keep `space-5` (10 px) from the window edge and from each other.
- **Panel:**
  - Border: 1 px `--line`, radius 6 px, `backdrop-filter: blur(4px)`.
  - Padding: `space-6` (12 px) for content panels, `space-3` × `space-5` (6 × 10 px) for bars.
- **Button:**
  - Border: 1 px `--line`, radius 4 px, padding 4 × 9 px, height at least 26 px.
  - States:
    - **Hover:** `rgba(255,255,255,.06)` background.
    - **On:** `--on-bg` background, `--on-txt` text, weight 600.
    - **Disabled:** opacity .4.
    - **Focus (keyboard):** 2 px `--acc` outline, 1 px offset.
- **Danger button** (new): border and text `--danger`. On hover the background is `rgba(255,93,93,.12)`.
- **Icon button** (new): 26 × 26 px, 16 px icon centred, no text, `title` attribute required.
- **Progress bar:** track 6 px high, `rgba(140,160,180,.2)`, radius 3 px. Fill `--acc`, or the severity colour when the value is a problem.
- **Card** (new, used by alerts):
  - Background `--panel-raised`, radius 6 px, padding `space-5`.
  - A **4 px left border** in the severity colour.

## 4. Icons

- Inline SVG, 16 × 16 view box, `stroke="currentColor"`, stroke width 1.5, round caps and joins, no fill unless stated.
- Stored as strings in `src/ui/icons.ts`: one exported constant per icon, used by the UI and drawn on the map.
- **Needed by SM6:**

| Icon id | Drawing | Colour where used |
|---|---|---|
| `breach` | Jagged crack: a zigzag line with 3 segments across a short horizontal wall line | `--danger` |
| `vacuum` | Circle with a downward arrow inside, 3 short dashes around it | `--vacuum` |
| `fire` | Flame: teardrop with an inner smaller teardrop | `--fire` |
| `noPower` | Lightning bolt with a diagonal strike-through | `--warn` |
| `badAir` | Three wavy horizontal lines with a small "×" at the top right | `--warn` |
| `broken` | Wrench crossed with a short crack line | `--danger` |
| `maintain` | Wrench | `--dim` on the map, `--txt` in panels |
| `suit` | Helmet: circle with a visor arc in the lower half | `--acc` |
| `alert` | Triangle with "!" | severity colour |
| `death` | Small cross (†) | `--dim` |
| `info` | Circle with "i" | `--info` |
| `close` | "×" | `--dim`, hover `--txt` |
| `jump` | Arrow pointing into a target (crosshair with arrow) | `--acc` |
| `chevronUp` / `chevronDown` | Simple chevrons | `--dim` |

## 5. Layout of the screen

Reference size: **1920 × 1080**. Everything is placed with fixed offsets from the window edges, so it works at any size down to the narrow-window rules below.

```
┌───────────────────────────── top bar (centred) ─────────────────────────────┐
│                       resource bar (centred, under it)                       │
├──────────┐                                                   ┌────────────┤
│ Tools    │                                                   │ Info       │
│ 200 px   │                    MAP (canvas)                   │ 250 px     │
│          │                                                   │            │
│          │                                     Crew panel    │            │
├──────────┤                                     290 px        ├────────────┤
│ Ship log │                                                   │ Alerts     │
│ 320 px   │          command bar / status (centred)           │ 280 px     │
└──────────┴───────────────────────────────────────────────────┴────────────┘
```

| Element | Anchor | Size | Notes |
|---|---|---|---|
| Top bar | top 10, centred | content width, max `100vw − 20` | Exists |
| **Resource bar** (new) | top: under the top bar + 6 px, centred | content width | Part of the `--top` calculation |
| Tools | left 10, top `--top` | 200 px wide | Bottom ends 10 px above the ship log |
| **Ship log** (new) | left 10, bottom 10 | 320 × 200 px (collapsed: 320 × 34 px) | |
| Info | right 10, top `--top` | 250 px wide | Bottom ends 10 px above the alerts stack |
| Crew panel | right 270, top `--top` | 290 px wide | Exists |
| **Alerts stack** (new) | right 10, bottom 10 | 280 px wide, up to 4 cards, grows upward | |
| Command bar | bottom 56, centred | content width | Exists |
| Status line | bottom 10, centred | content width | Exists |
| **Modals** (new) | centre | width given per modal | Over a backdrop `rgba(0,0,0,.55)` |

**`--top`** is the top bar height + the resource bar height + 6 px gap + 16 px. The existing `ResizeObserver` code in `main.ts` (`placePanels`) is extended to measure both bars.

**Narrow windows:**
- **At most 1280 px wide:** ship log and alerts are 280 px wide.
- **At most 900 px:** tools 170 px, info 210 px (exists). The ship log starts collapsed. The resource bar hides the trend arrows.
- **At most 640 px:** info hidden (exists). Alerts show only the top card.

**Layers (z-index):**

| Layer | z-index |
|---|---|
| Canvas | 0 |
| Panels | 1 |
| Command bar | 5 |
| Alerts | 6 |
| Help window | 5 (exists) |
| Modal backdrop | 10 |
| Modal | 11 |

## 6. Motion

| Motion | Duration and easing |
|---|---|
| Hover | 120 ms ease |
| Panel opening or collapsing | 200 ms ease-out (height or opacity) |
| Alert card in | slides 24 px from the right and fades in, 250 ms ease-out |
| Alert card out | fades out, 150 ms |
| Camera jump (log or alert "jump to") | 400 ms ease-in-out (pan and zoom) |

- **Map animations** (flames, breach particles) use the **sim clock**, so they freeze when the game is paused. See M5.6.
- With `prefers-reduced-motion: reduce`:
  - All UI motion becomes instant.
  - Map flames are drawn still.
  - The camera jumps without animating.

## 7. Text

- **Sentence case** everywhere ("Ship log", not "Ship Log"). Headings are uppercase only by CSS.
- **Game time:** `Day 14, 06:20`.
  - Day = `floor(time / DAY_SECONDS) + 1`.
  - Clock = `(time mod DAY_SECONDS) / DAY_SECONDS × 24 h`, as `HH:MM` with leading zeros.
  - The helper is `formatTime(t)` in `src/ui/format.ts` (new).
- **Numbers:**

| Kind | Format | Example |
|---|---|---|
| Pressure | 1 decimal + kPa | `21.0 kPa` |
| Gas amount | integer | `1 680` |
| Water | integer + L | `120 L` |
| Power | integer + MW | `84 / 96 MW` |
| Percent | integer + % | `72 %` |
| Days left | `< 1 day`, `1.5 days` (1 decimal below 10), `12 days`, `∞` | |

  - A thin space (U+2009) is used as the thousands separator.
  - A space goes before `%`, as the game already does.
- **Machine and crew names** come from the game data, never typed out in the UI code.
- **Message style:** what happened, then why, then what helps. For example: *"Algae tank stopped: no water. Drinking water is 0 L."* No exclamation marks except in danger alert titles.

## 8. Map overlays (drawn on the canvas)

- **Room icons:** drawn at the room's centre (average of its triangle centroids) at a **fixed screen size**:
  - A 20 px circle, `rgba(10,14,20,.85)`, with a 1 px ring in the icon's colour, and the 14 px icon inside.
  - Up to 3 icons side by side, 4 px apart, sorted by severity (danger first).
  - They are hidden when the camera scale is below 6 px per square.
- **Machine badges:** 12 px icons at the machine box's top-right corner, inside the box, at a fixed screen size. They are hidden below 14 px per square.
- **Map text:** Tiny style, white, with a 3 px `rgba(0,0,0,.75)` outline (as the machine labels do today).

## 9. Simulation conventions

These hold for every SM6 spec.

- **Time:**
  - `DT` = 0.1 s per step.
  - One game day is `DAY_SECONDS` = 60 sim seconds. One game hour is 2.5 sim seconds.
  - "Sim seconds" equal real seconds at 1×.
  - **Slow processes** (wear, healing, budgets) are given **per game day**.
  - **Acute processes** (vacuum, fire, flow) are given **per sim second**, because the player must be able to react at 1×.
- **Constants:**
  - Every number in a spec is a named constant.
  - Shared ones go in `src/sim/constants.ts`. Module-only ones go at the top of their module.
  - Every constant has a one-line comment with its unit.
- **Randomness:** only `sim.rng` (seeded), never `Math.random`, so a seed replays the same run.
- **Order of a step** (`stepSim` in `world.ts`, extended by SM6). The current order is kept, and new parts slot in like this:
  1. Topology (cached by ship revision): rooms, networks, **hull exposure**.
  2. Power: including **reactor fluctuation** and **condition** factors.
  3. Jobs added: repairs, corpses, **maintenance, rescue, extinguish**.
  4. Crew: breathe, needs, **vacuum exposure, injuries, healing**, decide, act.
  5. Water, food and ice: including **electrolysis** and **culture**.
  6. Air: algae, terminals, vents, **holes**, doors, **airlock cycles, door gulps**.
  7. **Fire.**
  8. Contamination.
  9. Ice chunks.
  10. **Wear.**
  11. **Event director.**
  12. Time, **log**, report.
- **Saves:**
  - Each phase that adds saved data raises `SHIP_VERSION` by 1 and adds the old version to `LOADABLE_VERSIONS`.
  - Missing fields load with the defaults the spec gives.
  - Older saves must always load.
- **Tests:**
  - One test file per new module in `tests/`, plus the acceptance checks each spec lists.
  - A phase is done when `npm test` and `npm run build` pass and its acceptance checks pass. `npm test` is the quick suite; `npm run test:long` runs once at the end of a phase that changes the simulation rules, after asking (see `CLAUDE.md`).
- **Branches:** one branch per phase, named `sm6-p<number>-<short-name>`, for example `sm6-p2-hull`. Merged into `main` when tests and build pass.

## 10. Each spec's layout

Every phase spec in `docs/SM6/` uses the same sections, in this order:

1. **Goal and done-when**
2. **Parameters** (table: name, value, unit, where)
3. **Data and save format**
4. **Rules, step by step**
5. **Edge cases**
6. **Interface** (exact layout, states, text)
7. **Log entries** (exact text)
8. **Files**
9. **Acceptance checks**
10. **Defaults chosen** (taste decisions made in the spec, to review)
