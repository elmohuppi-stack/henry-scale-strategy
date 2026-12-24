// Indev 0.4: build the ship (floor, walls, doors, machines, cables, pipes), shapes for the paint tools,
// simulation with power, oxygen, water, wastewater, biomass and food, ice chunks, repairs and problem views.
// Grid: squares, each split into four triangles (see sim/grid.ts).

import { createDefaultShip, defaultShipCenter } from './sim/defaultShip';
import { exposureOf, levelAt } from './sim/air';
import { cellKey, centroid, distToSegment, edgeCells, edgeWorld, FIELD_AREA_M2, nearestEdge, nearestLattice, parseCell, pointToCell, squareCenter, type Pt } from './sim/grid';
import { recordChanges, type LogEntry, writeLog } from './sim/log';
import { explain, roomFlags } from './sim/explain';
import { BROKEN_AT, CO2_SAFE_MAX, DAY_SECONDS, ELECTRO_FILL_TARGET, MAINTAIN_AT, O2_TARGET_MIN, SUIT_O2, SUIT_RETURN_AT, SUITS_PER_LOCKER, VACUUM_KPA } from './sim/constants';
import { airlockRooms, beyond, cycleTo, freshAirlock, setAirlockHold, type AirlockRoom, sideEdge, type Side } from './sim/airlock';
import { renderResourceBar, type ResItem, type Trend } from './ui/resourceBar';
import { renderLog, type LogFilter } from './ui/logPanel';
import { renderAlerts } from './ui/alerts';
import { initSound, playLogSounds, playSound, setSoundPrefs, soundPrefs, unlockSound } from './ui/sound';
import { esc, fmtNum, formatTime, partName } from './ui/format';
import { MACHINE_STATES, MACHINES, machineCells } from './sim/machines';
import { type MachineInst, type Room, Ship, type ShipData } from './sim/ship';
import { BRUSH_SIZES, boundaryEdges, brushCells, type BrushSize, DEFAULT_OPTS, edgesToCells, SHAPE_GROUPS, SHAPES, type ShapeKind, type ShapeOpts, type ShapeTarget, shapeTarget } from './sim/shapes';
import { breachRandom, createSim, cutRandomCable, DT, grabChunkAt, type Report, sealBreaches, type SimState, stateLabel, stepSim } from './sim/world';
import { condition, isAlive, isSuited, type CrewMember } from './sim/crew';
import { EVENT_IDS, EVENT_NAMES, type EventId, fireEvent, freshDirector } from './sim/events';
import { freshScenario, GOAL_DAYS } from './sim/scenario';
import { seeded } from './sim/rng';
import { openNewGame, type NewGameChoice } from './ui/newGame';
import { summaryHtml } from './ui/summary';
import { Hints, type HintId } from './ui/hints';
import { LIVING, requestUpkeep } from './sim/condition';
import { addJob, breachCell, JOB_NAMES, WORK_S, SKILL_NAMES, SKILLS, skillLevel, type JobKind, xpForLevel, xpToNext } from './sim/jobs';
import { capacities, efficiency, immunity, injured, injureRandomOuter, PARTS, pain } from './sim/body';
import { type Camera, type CrewView, type Ghost, type Overlay, Renderer, type ViewMode } from './view/renderer';
import { crewPoint, extrapolate } from './view/glide';
import { applyOrder, ORDER_NAMES, orderId, orderProblem, type Order, type OrderMode, type OrderWhat } from './sim/orders';
import { ACTIONS, actionForKey, assignKey, clashOf, defaultKeyMap, keyLabel, loadKeyMap, normaliseKey, saveKeyMap, type KeyMap } from './ui/keybindings';
import './style.css';

type ToolId =
  | 'select' | 'floor' | 'floor-remove' | 'wall' | 'wall-remove' | 'door' | 'door-remove' | 'hull' | 'hull-remove'
  | 'machine' | 'machine-remove' | 'cable' | 'pipe' | 'co2pipe' | 'cut' | 'repair' | 'grab' | 'airlock';
interface Tool { id: ToolId; name: string; color: string; hint: string }

const TOOLS: Tool[] = [
  { id: 'select', name: 'Select', color: '#4fd1ff', hint: 'Click a room to show its data.' },
  { id: 'floor', name: 'Place floor', color: '#5fe08a', hint: 'Paint floor with the shape below. Shift removes. The crew plates the hull as it builds.' },
  { id: 'floor-remove', name: 'Remove floor', color: '#ff5d5d', hint: 'Removes floor with the shape below, together with walls, doors, machines, cables and pipes on it.' },
  { id: 'wall', name: 'Draw wall', color: '#a0dcff', hint: 'Walls on edges between two floor cells. Lines or outlines of the shape below. Shift removes.' },
  { id: 'wall-remove', name: 'Remove wall', color: '#ff8a6d', hint: 'Removes walls and doors on the edges of the shape below.' },
  { id: 'door', name: 'Place door', color: '#e0b13a', hint: 'Click an interior edge to place a door (replaces the wall).' },
  { id: 'door-remove', name: 'Remove door', color: '#ff8a6d', hint: 'Click a door to remove it. An open edge remains.' },
  { id: 'airlock', name: 'Place airlock door', color: '#f0a04b', hint: 'Click an interior edge or a plated hull edge to make an airlock door. Click again to remove it. An airlock needs two airlock doors and a pressure pump in its room.' },
  { id: 'hull', name: 'Plate hull', color: '#a8b1ba', hint: 'Plate open edges of the outer hull. The crew does the work.' },
  { id: 'hull-remove', name: 'Remove hull plating', color: '#ff5d5d', hint: 'Open edges of the outer hull to space. The room behind them loses its air.' },
  { id: 'machine', name: 'Place machine', color: '#ffb86b', hint: 'Click to queue the machine selected below: the crew builds it. Green = fits, red = not possible.' },
  { id: 'machine-remove', name: 'Remove machine', color: '#ff8a6d', hint: 'Click to remove the machine under the pointer (or a planned build on that square).' },
  { id: 'cable', name: 'Lay cable', color: '#ffd24d', hint: 'Cables carry power. A cut cable carries nothing. Shift removes.' },
  { id: 'pipe', name: 'Lay O2 pipe', color: '#7fe6ff', hint: 'O2 pipes carry oxygen between the air pump, the O2 tanks, outlets and intakes. Shift removes.' },
  { id: 'co2pipe', name: 'Lay CO2 pipe', color: '#c7b6ff', hint: 'CO2 pipes carry carbon dioxide between the air pump, the CO2 tanks, inlets and intakes. Shift removes.' },
  { id: 'cut', name: 'Cut cable', color: '#ff3b3b', hint: 'Cuts the cables under the shape below, to test the grid. Shift repairs.' },
  { id: 'repair', name: 'Repair', color: '#9fe0ff', hint: 'Click a breach in the hull or paint over cut cables to queue repairs. The crew does the work.' },
  { id: 'grab', name: 'Grab ice', color: '#bfe9ff', hint: 'Click an ice chunk within reach: the crew hauls its ice into the hangar.' },
];
/** Tools that paint triangles (floor, cables, pipes, cut, repair) and tools that paint walls */
const CELL_TOOLS: ToolId[] = ['floor', 'floor-remove', 'cable', 'pipe', 'co2pipe', 'cut', 'repair'];
const WALL_TOOLS: ToolId[] = ['wall', 'wall-remove', 'hull', 'hull-remove'];
const VIEWS: { id: ViewMode; name: string }[] = [
  { id: 'normal', name: 'Normal' },
  { id: 'energie', name: 'Power' },
  { id: 'luft', name: 'O2' },
  { id: 'co2', name: 'CO2' },
  { id: 'wasser', name: 'Water' },
  { id: 'probleme', name: 'Problems' },
];
const SPEEDS = [1, 3, 9, 15];
const STORAGE_KEY = 'raumschiff-dreieck:schiff';
const NO_SET = new Set<string>();

/** Options that each shape shows in the panel */
type OptKey = keyof ShapeOpts;
interface OptField { key: OptKey; label: string; min?: number; max?: number; step?: number; options?: [string, string][] }
const OPT_FIELDS: Partial<Record<ShapeKind, OptField[]>> = {
  rounded: [{ key: 'radius', label: 'Corner radius (0 = square)', min: 0, max: 6, step: 0.5 }],
  rectfix: [{ key: 'width', label: 'Width (squares)', min: 1, max: 40, step: 1 }, { key: 'height', label: 'Height (squares)', min: 1, max: 40, step: 1 }],
  ellfix: [{ key: 'width', label: 'Width (squares)', min: 1, max: 40, step: 1 }, { key: 'height', label: 'Height (squares)', min: 1, max: 40, step: 1 }],
  grid: [{ key: 'spacing', label: 'Spacing (squares)', min: 2, max: 12, step: 1 }],
  invgrid: [{ key: 'spacing', label: 'Spacing (squares)', min: 2, max: 12, step: 1 }],
  checker: [{ key: 'spacing', label: 'Square size (squares)', min: 1, max: 12, step: 1 }],
  parallel: [{ key: 'gap', label: 'Distance (squares)', min: 1, max: 8, step: 1 }],
  arc: [{ key: 'arcDeg', label: 'Span', options: [['90', '90°'], ['180', '180°'], ['270', '270°'], ['360', '360° (ring)']] }],
  lshape: [{ key: 'horizontalFirst', label: 'Corner', options: [['true', 'Horizontal first'], ['false', 'Vertical first']] }],
};

// ---------- State ----------
let ship: Ship = loadStored() ?? createDefaultShip();
let sim: SimState = createSim(ship);
let seenDanger = new WeakSet<LogEntry>(sim.log);
let alertCards: LogEntry[] = [];
let trendHist: TrendSample[] = [];
let roomFlagCache = new Map<string, Set<string>>();
let logFilter: LogFilter = 'all';
let logPanelKey = '';
let alertPanelKey = '';
let camTween: { from: number[]; to: number[]; t0: number } | null = null;
const AUTOPAUSE_KEY = 'raumschiff-dreieck:autopause';
const LOGOPEN_KEY = 'raumschiff-dreieck:logopen';
const TREND_WINDOW_S = 2.5;
const TREND_FLAT = 0.01;
const RUNOUT_RED_DAYS = 2;
let autopause = localStorage.getItem(AUTOPAUSE_KEY) !== '0';
let logOpen = (localStorage.getItem(LOGOPEN_KEY) ?? (window.innerWidth > 900 ? '1' : '0')) === '1';
let lastReport: Report | null = null;
let paused = true;
let speedIdx = 0;
let simAcc = 0;
let lastTick = performance.now();
let lastInfo = 0;
let lastAnimDraw = 0;
/** Crew positions after the last simulation step and before it: the picture is extrapolated between steps (M5.6, phase 1) */
let crewNow = new Map<number, Pt>();
let crewPrev = new Map<number, Pt>();
let gridOn = false;
let roomCache: { rev: number; rooms: Room[] } | null = null;

function crewPositions(): Map<number, Pt> {
  const out = new Map<number, Pt>();
  for (const c of sim.crew) if (isAlive(c)) out.set(c.id, crewPoint(c.cell, c.path[0] ?? null, c.progress));
  return out;
}

/** Crew as drawn now: between the last two steps, moving on by the share of the next step already elapsed. */
function crewViews(): CrewView[] {
  const f = paused ? 0 : Math.min(1, simAcc / DT);
  return sim.crew.filter(isAlive).map((c) => {
    const now = crewNow.get(c.id) ?? crewPositions().get(c.id)!;
    const prev = crewPrev.get(c.id) ?? now;
    const [x, y] = extrapolate(now, prev, f);
    const next = c.path[0];
    let dx = 1, dy = 0;
    if (next) {
      const [nx, ny] = centroid(...parseCell(next));
      const [cx, cy] = centroid(...parseCell(c.cell));
      dx = nx - cx; dy = ny - cy;
    }
    return { id: c.id, x, y, dx, dy, moving: next !== undefined, state: c.state, carry: c.carrying ? c.carrying.kind : null, injured: injured(c.body), suited: isSuited(c), decompressing: condition(c, 'decompression') > 0, rescueWait: sim.jobs.some((j) => j.kind === 'rescue' && j.crewId === c.id && j.assignee === null), suitLow: c.suit !== null && c.suit.air < SUIT_RETURN_AT * SUIT_O2 };
  });
}

/** Squares of rooms with an unpowered machine: darkened in the normal view. */
function dimCells(): Set<string> {
  const out = new Set<string>();
  if (!lastReport) return out;
  if (!roomCache || roomCache.rev !== ship.revision) roomCache = { rev: ship.revision, rooms: ship.rooms() };
  for (const room of roomCache.rooms) {
    if (room.machines.some((a) => lastReport!.unpowered.has(a))) for (const k of room.cells) out.add(k);
  }
  return out;
}
let reportRev = -1;
let viewMode: ViewMode = 'normal';
let tool: ToolId = 'select';
let shape: ShapeKind = 'brush';
let opts: ShapeOpts = { ...DEFAULT_OPTS };
let brushSize: BrushSize = 'regular';
let machineId = 'koje';
const [cx0, cy0] = defaultShipCenter();
const cam: Camera = { x: cx0, y: cy0, scale: 12 };
const undoStack: ShipData[] = [];
const redoStack: ShipData[] = [];
let selectedCell: string | null = null;
let mouse: Pt | null = null; // world coordinates
let pan: { sx: number; sy: number; cx: number; cy: number } | null = null;
/** A press with a tool that paints: freeform strokes apply while moving, shapes apply on release */
interface Stroke {
  tool: ToolId;
  /** null for doors and similar single-edge tools */
  shape: ShapeKind | null;
  remove: boolean;
  before: ShipData;
  rev: number;
  start: Pt;
  cur: Pt;
  last: Pt;
  /** Freeform line: edges collected along the path */
  edges: Set<string>;
}
let stroke: Stroke | null = null;
let flash: { text: string; until: number } | null = null;
let dirty = true;
/** The run summary has been shown for this result (SM6 phase 11) */
let summaryShown = false;
const hints = new Hints(document.getElementById('hint')!);

const canvas = document.getElementById('view') as HTMLCanvasElement;
const renderer = new Renderer(canvas);
// Sprites load in the background: redraw when one is ready
renderer.onAsset = () => { dirty = true; };
const $ = (id: string) => document.getElementById(id)!;

// ---------- Storage ----------
function loadStored(): Ship | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? Ship.fromJSON(JSON.parse(raw)) : null;
  } catch { return null; }
}
function store(): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(ship.toJSON())); } catch { /* full or blocked */ }
}
function commit(before: ShipData): void {
  undoStack.push(before);
  if (undoStack.length > 200) undoStack.shift();
  redoStack.length = 0;
  store();
  refreshUi();
}
/** Replaces the whole ship (New, Example, Import): the simulation restarts. */
function replaceShip(next: Ship): void {
  commit(ship.toJSON());
  ship = next;
  sim = createSim(ship);
  resetAlerts();
  reportRev = -1;
  selectedCell = null;
  store();
  refreshUi();
}
function undo(): void {
  const prev = undoStack.pop();
  if (!prev) return;
  redoStack.push(ship.toJSON());
  const roster = ship.crewState; // undo rewinds the build, not the crew
  ship = Ship.fromJSON(prev);
  ship.crewState = roster;
  store();
  refreshUi();
}
function redo(): void {
  const next = redoStack.pop();
  if (!next) return;
  undoStack.push(ship.toJSON());
  const roster = ship.crewState; // redo rewinds the build, not the crew
  ship = Ship.fromJSON(next);
  ship.crewState = roster;
  store();
  refreshUi();
}

// ---------- Simulation ----------
/** Report for the current state without advancing the simulation (only when paused). */
function previewReport(): Report {
  recordChanges(ship, sim); // breaches and cables changed while paused are logged in the real log
  checkAlerts();
  return stepSim(ship, {
    ...sim,
    log: sim.log.map((e) => ({ ...e })), // the preview writes into copies, which are thrown away
    issueLogAt: { ...sim.issueLogAt },
    o2: { ...sim.o2 },
    co2: { ...sim.co2 },
    roomOf: { ...sim.roomOf },
    tanks: { ...sim.tanks },
    ventOn: { ...sim.ventOn },
    charge: { ...sim.charge },
    breaches: [...sim.breaches],
    chunks: sim.chunks.map((c) => ({ ...c })),
    // the crew is changed by a step, so the preview works on copies
    crew: sim.crew.map((c) => structuredClone(c)),
    corpses: sim.corpses.map((k) => ({ ...k })),
    nextChunkAt: Infinity, // a preview never spawns chunks
  }, DT);
}
/** After an action that changes the simulation state while it is paused. */
function afterSimChange(): void {
  if (paused) lastReport = previewReport();
  refreshUi();
}
/** The run is lost: the speed controls are locked until a new game (SM6 phase 11). */
function scenarioLost(): boolean {
  return ship.crewState?.scenario?.result?.kind === 'lost';
}

function togglePause(): void {
  if (scenarioLost()) { flashMsg('The crew is gone. Start a new game.'); return; }
  paused = !paused;
  lastTick = performance.now();
  reportRev = -1;
  refreshUi();
}

// ---------- Tools ----------
const isCellTool = () => CELL_TOOLS.includes(tool);
const isWallTool = () => WALL_TOOLS.includes(tool);
const isShapeTool = () => isCellTool() || isWallTool();

/** Shapes offered for the current tool: freeform brush for cells, freeform line for walls. */
function shapesForTool(): ShapeKind[] {
  const all = Object.keys(SHAPES) as ShapeKind[];
  if (isCellTool()) return all.filter((s) => s !== 'free');
  if (isWallTool()) return all.filter((s) => s !== 'brush');
  return [];
}
function ensureShape(): void {
  if (!isShapeTool()) return;
  if (!shapesForTool().includes(shape)) shape = isWallTool() ? 'free' : 'brush';
}

/** Cells painted by a tool. Remove = true clears instead of paints. */
function applyCells(t: ToolId, cells: string[], remove: boolean): void {
  for (const k of cells) {
    switch (t) {
      case 'floor': construct(remove ? 'decon' : 'build', 'floor', k); break;
      case 'floor-remove': construct('decon', 'floor', k); break;
      case 'cable': construct(remove ? 'decon' : 'build', 'cable', k); break;
      case 'pipe': construct(remove ? 'decon' : 'build', 'pipe', k); break;
      case 'co2pipe': construct(remove ? 'decon' : 'build', 'co2pipe', k); break;
      case 'cut': ship.setCableBroken(k, !remove); break;
      case 'repair': queueRepair(k); break;
      default: break;
    }
  }
}
/** Plating on outer edges (SM6 phase 2). Edges that cannot take the change (not outer, already so) are skipped. */
function applyHull(edges: string[], remove: boolean): void {
  let openRoom: string | null = null;
  for (const e of edges) {
    if (!remove) { construct('build', 'hull', e); continue; }
    if (ship.edgeKind(e) !== 'hull' || !ship.hull.has(e)) continue;
    const [p, q] = edgeCells(e);
    const room = ship.roomAt(cellKey(...(ship.floor.has(cellKey(...p)) ? p : q)));
    if (room && ((sim.o2[room.anchor] ?? 0) + (sim.co2[room.anchor] ?? 0)) / room.cells.length > VACUUM_KPA) openRoom ??= room.type;
    construct('decon', 'hull', e);
  }
  if (openRoom) flashMsg(`Removing plating opens the ${openRoom} to space.`);
}
/** Walls on edges. Removing also removes doors. */
function applyWalls(edges: string[], remove: boolean): void {
  for (const e of edges) {
    if (!remove) { construct('build', 'wall', e); continue; }
    construct('decon', 'door', e); // a door goes with its wall
    construct('decon', 'wall', e);
  }
}
/** Lines and areas: walls use the edges (or the outline of an area), other tools use the triangles. */
function applyTarget(t: ToolId, target: ShapeTarget, remove: boolean): void {
  const edges = target.edges ?? boundaryEdges(target.cells ?? []);
  if (t === 'hull' || t === 'hull-remove') applyHull(edges, remove);
  else if (WALL_TOOLS.includes(t)) applyWalls(edges, remove);
  else applyCells(t, target.cells ?? edgesToCells(target.edges ?? []), remove);
}
function paintAt(p: Pt, remove: boolean): void {
  applyCells(tool, brushCells(p, brushSize), remove);
}
/** Calls fn for points along the segment a→b, every quarter square. */
function sampleAlong(a: Pt, b: Pt, fn: (p: Pt) => void): void {
  const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.25));
  for (let i = 1; i <= steps; i++) fn([a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps]);
}
function machineAction(p: Pt): void {
  const cell = cellAt(p);
  const before = ship.toJSON();
  const roster = ship.crewState;
  if (tool === 'machine') {
    const problem = ship.machineProblem(cell, machineId) ?? reservedProblem(cell, machineId);
    if (problem) { flashMsg(problem); return; }
    if (roster && crewAlive()) {
      // Building is a job: the crew places the machine when the work is done
      if (roster.jobs.some((j) => j.kind === 'build' && j.cell === cell)) { flashMsg('A build is already planned here.'); return; }
      addJob(roster.jobs, { kind: 'build', cell, to: null, machine: machineId, facing: 0 });
      flashMsg('Build queued for the crew.');
    } else {
      ship.placeMachine(cell, machineId);
    }
    commit(before);
    return;
  }
  // Remove machine: a planned build here is cancelled; a machine is deconstructed (a crew order)
  const i = roster ? roster.jobs.findIndex((j) => j.kind === 'build' && j.cell === cell && j.assignee === null) : -1;
  if (roster && i >= 0) {
    roster.jobs.splice(i, 1);
    flashMsg('Planned build removed.');
    commit(before);
    return;
  }
  const m = ship.machineAt(cell);
  if (!m) { flashMsg('There is no machine here.'); return; }
  deconstructMachine(m.anchor);
  commit(before);
}

/** The breach edge nearest to p (within reach), or null. */
function nearestBreach(p: Pt, maxDist = 0.6): string | null {
  let best: string | null = null;
  let bestD = maxDist;
  for (const e of sim.breaches) {
    const [a, b] = edgeWorld(e);
    const d = distToSegment(p, a, b);
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

/** Queues a repair job for a cut cable (no change if one is queued already). */
function queueRepair(cell: string): void {
  const roster = ship.crewState;
  if (!roster || !ship.brokenCables.has(cell)) return;
  if (!roster.jobs.some((j) => j.kind === 'repair' && j.cell === cell)) addJob(roster.jobs, { kind: 'repair', cell, to: null });
}

/** Queues a repair job for the breach on an edge; the crew seals it. */
function queueBreachRepair(edge: string): void {
  const before = ship.toJSON();
  const roster = ship.crewState;
  if (!roster) { flashMsg('No crew on this ship to seal the breach.'); return; }
  const k = breachCell(ship, edge);
  if (roster.jobs.some((j) => j.kind === 'repair' && j.cell === k)) { flashMsg('A repair is already queued here.'); return; }
  addJob(roster.jobs, { kind: 'repair', cell: k, to: null });
  flashMsg(roster.crew.some(isAlive) ? 'Repair queued for the crew.' : 'Repair queued: nobody on board yet.');
  commit(before);
}

/** Machine chosen with the Select tool (its command bar is shown), and a relocation waiting for its target square. */
let selectedMachine: string | null = null;
let relocating: { from: string; facing: number } | null = null;

/** Squares that planned builds and relocations will use: a new machine may not claim them. */
function reservedCells(): Set<string> {
  const out = new Set<string>();
  for (const j of ship.crewState?.jobs ?? []) {
    if (j.kind === 'build' && j.machine) for (const k of machineCells(j.machine, j.cell)) out.add(k);
    if (j.kind === 'relocate' && j.machine && j.to) for (const k of machineCells(j.machine, j.to)) out.add(k);
  }
  return out;
}
function reservedProblem(cell: string, type: string): string | null {
  const res = reservedCells();
  return machineCells(type, cell).some((k) => res.has(k)) ? 'Another planned build or move uses that space.' : null;
}

/** Relocations shown on the map: the machine and where it is going. */
function relocationMarks(): { from: string; to: string }[] {
  return (ship.crewState?.jobs ?? []).filter((j) => j.kind === 'relocate' && j.from && j.to).map((j) => ({ from: j.from!, to: j.to! }));
}

function startRelocate(anchor: string): void {
  const m = ship.machineAt(anchor);
  if (!m) return;
  if (!crewAlive()) { flashMsg('Nobody on board to move it.'); return; }
  relocating = { from: anchor, facing: m.facing };
  flashMsg(`${MACHINES[m.type]?.name ?? m.type}: click the new square. R rotates, right-click or Esc cancels.`);
}

/** Places the relocation order for the chosen machine at `cell`. Without a crew the machine moves at once. */
function relocateTo(cell: string): void {
  if (!relocating) return;
  const { from, facing } = relocating;
  const m = ship.machineAt(from);
  if (!m) { relocating = null; flashMsg('The machine is gone.'); return; }
  if (!ship.floor.has(cell)) { relocating = null; flashMsg('Relocation cancelled.'); return; }
  const problem = ship.machineProblem(cell, m.type) ?? reservedProblem(cell, m.type);
  if (problem) { flashMsg(problem); return; }
  const before = ship.toJSON();
  if (!crewAlive() || !ship.crewState) {
    ship.removeMachineAt(from);
    ship.placeMachine(cell, m.type, facing);
    relocating = null;
    commit(before);
    return;
  }
  addJob(ship.crewState.jobs, { kind: 'relocate', cell: from, to: cell, machine: m.type, facing, from });
  relocating = null;
  flashMsg('Relocation queued for the crew.');
  commit(before);
}

/** Cancels planned relocations of a machine that nobody has started. */
function cancelRelocations(anchor: string): boolean {
  const roster = ship.crewState;
  if (!roster) return false;
  let any = false;
  for (let i = roster.jobs.length - 1; i >= 0; i--) {
    const j = roster.jobs[i];
    if (j.kind === 'relocate' && j.from === anchor && j.assignee === null) { roster.jobs.splice(i, 1); any = true; }
  }
  return any;
}

/** Deconstructs a machine: a crew order, or at once without a crew. A planned relocation of it is cancelled. */
function deconstructMachine(anchor: string): void {
  cancelRelocations(anchor);
  construct('decon', 'machine', anchor);
}

function rotateMachine(anchor: string): void {
  const m = ship.machineAt(anchor);
  if (!m) return;
  const before = ship.toJSON();
  ship.setFacing(anchor, m.facing + 1);
  commit(before);
  flashMsg(`${MACHINES[m.type].name} rotated.`);
}

function cycleMachine(anchor: string): void {
  const m = ship.machineAt(anchor);
  if (!m) return;
  const next = MACHINE_STATES[(MACHINE_STATES.indexOf(m.state) + 1) % MACHINE_STATES.length];
  const before = ship.toJSON();
  ship.setState(anchor, next);
  commit(before);
  flashMsg(`${MACHINES[m.type].name}: ${stateLabel(next)}.`);
}

/** Command bar under the map: shown while a machine is selected. */
/** The emergency vent's command (SM6 phase 10): with crew inside the first click asks for a second one. */
let ventArmed: { anchor: string; at: number } | null = null;
function crewInside(anchor: string): number {
  const room = ship.roomAt(anchor);
  if (!room) return 0;
  return sim.crew.filter((c) => c.state !== 'dead' && room.cells.includes(c.cell)).length;
}
function ventButton(anchor: string): string {
  if (ship.ventOpen.has(anchor)) return '<button data-cmd="vent" class="danger">Close vent</button>';
  const working = (lastReport?.powered.has(anchor) ?? false) && ship.conditionOf(anchor) > 0;
  if (!working) return '<button data-cmd="vent" disabled title="The vent needs power and must not be broken.">Vent room</button>';
  const inside = crewInside(anchor);
  const armed = ventArmed?.anchor === anchor && sim.time - ventArmed.at <= 3;
  const label = inside > 0 && armed ? `${inside} crew inside. Click again to vent.` : 'Vent room';
  return `<button data-cmd="vent" class="danger">${label}</button>`;
}
function toggleVent(anchor: string): void {
  if (ship.ventOpen.has(anchor)) { ship.setVent(anchor, false); ventArmed = null; return; }
  const inside = crewInside(anchor);
  const armed = ventArmed?.anchor === anchor && sim.time - ventArmed.at <= 3;
  if (inside > 0 && !armed) { ventArmed = { anchor, at: sim.time }; return; }
  ventArmed = null;
  ship.setVent(anchor, true);
}

function renderCommandBar(): void {
  const bar = $('command-bar');
  const m = selectedMachine ? ship.machineAt(selectedMachine) : undefined;
  bar.hidden = !m;
  if (!m) return;
  const planned = (ship.crewState?.jobs ?? []).some((j) => j.kind === 'relocate' && j.from === m.anchor);
  bar.innerHTML = `<span class="name">${MACHINES[m.type].name}</span>
    <button data-cmd="relocate"${relocating ? ' disabled' : ''}>Relocate</button>
    <button data-cmd="rotate">Rotate</button>
    <button data-cmd="state">State</button>
    <button data-cmd="decon">Deconstruct</button>
    ${planned ? '<button data-cmd="cancel-relocate">Cancel relocation</button>' : ''}
    ${m.type === 'notventil' ? ventButton(m.anchor) : ''}`;
}
$('command-bar').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-cmd]');
  if (!b || !selectedMachine) return;
  const a = selectedMachine;
  const before = ship.toJSON();
  switch (b.dataset.cmd) {
    case 'relocate': startRelocate(a); break;
    case 'rotate': rotateMachine(a); break;
    case 'state': cycleMachine(a); break;
    case 'decon': deconstructMachine(a); commit(before); break;
    case 'cancel-relocate': cancelRelocations(a); commit(before); break;
    case 'vent': toggleVent(a); commit(before); break;
  }
  refreshUi();
});

/** Crew panel, Jobs tab: priorities per job kind, skill levels, and the open jobs. */
function jobsTabHtml(c: CrewMember): string {
  const kinds = Object.keys(JOB_NAMES) as JobKind[];
  const prio = kinds.map((k) => {
    const opts = [0, 1, 2, 3, 4].map((n) => `<option value="${n}"${c.priority[k] === n ? ' selected' : ''}>${n}</option>`).join('');
    return `<tr><td>${JOB_NAMES[k]}</td><td><select data-prio="${k}">${opts}</select></td></tr>`;
  }).join('');
  const skills = SKILLS.map((s) => {
    const xp = c.skills[s];
    const lvl = skillLevel(xp);
    const into = (xp - xpForLevel(lvl)) / xpToNext(lvl);
    return `<tr><td>${SKILL_NAMES[s]}</td><td>${lvl}</td><td>${Math.round(into * 100)} %</td></tr>`;
  }).join('');
  const orderCounts = new Map<string, number>();
  for (const o of ship.orders.values()) {
    const name = `${o.mode === 'build' ? 'Build' : 'Take down'} ${ORDER_NAMES[o.what]}`;
    orderCounts.set(name, (orderCounts.get(name) ?? 0) + 1);
  }
  const orderRows = [...orderCounts].map(([name, n]) => `<tr><td>${name}</td><td>${n} left</td><td>crew</td></tr>`).join('');
  const open = (ship.crewState?.jobs ?? []).map((j) => {
    const who = j.assignee === null ? '' : (ship.crewState?.crew.find((x) => x.id === j.assignee)?.name ?? '');
    const where = j.to ? `${j.cell} → ${j.to}` : j.cell;
    const cancel = j.assignee === null ? ` <button data-cancel="${j.id}">Cancel</button>` : '';
    return `<tr><td>${JOB_NAMES[j.kind]}</td><td>${where}</td><td>${who || 'waiting'}${cancel}</td></tr>`;
  }).join('');
  return `<table class="crew">${prio}</table>
    <div class="sub">Skills</div><table class="crew"><tr><td><b>Skill</b></td><td><b>Level</b></td><td><b>To next</b></td></tr>${skills}</table>
    <div class="sub">Open jobs and orders</div>${open || orderRows ? `<table class="crew">${orderRows}${open}</table>` : '<div class="sub">None.</div>'}`;
}

/** Crew alive on the ship? Without one, changes apply at once: nobody could carry out an order. */
function crewAlive(): boolean {
  return ship.crewState?.crew.some(isAlive) ?? false;
}

/**
 * A construction change (M5.5). A planned opposite order is cancelled instead (shift over a planned item).
 * Changes that make no sense do nothing. Otherwise: without a living crew the change happens at once;
 * with one, it becomes an order for the crew.
 */
function construct(mode: OrderMode, what: OrderWhat, key: string): void {
  const o: Order = { mode, what, key };
  const opposite = orderId({ mode: mode === 'build' ? 'decon' : 'build', what, key });
  if (ship.orders.has(opposite)) { ship.removeOrder(opposite); return; }
  if (orderProblem(ship, o) !== null) return;
  if (!crewAlive()) { applyOrder(ship, o); return; }
  ship.addOrder(o);
}

/** Cancels a job that nobody is working on. */
function cancelJob(id: number): void {
  const roster = ship.crewState;
  if (!roster) return;
  const i = roster.jobs.findIndex((j) => j.id === id && j.assignee === null);
  if (i < 0) return;
  const before = ship.toJSON();
  roster.jobs.splice(i, 1);
  commit(before);
}
function flashMsg(text: string): void {
  flash = { text, until: Date.now() + 2500 };
  updateStatus();
}

/** Triangle (cell key) under a world point. */
function cellAt(p: Pt): string {
  return cellKey(...pointToCell(p[0], p[1]));
}
/** The room whose map icon is under p (SM6 phase 1), or null. Icons sit just below the room's anchor square's centre. */
function roomIconAt(p: Pt): Room | null {
  for (const anchor of roomFlagCache.keys()) {
    const [x, y] = squareCenter(anchor);
    if (Math.hypot(p[0] - x, p[1] - (y + 0.3)) < 0.5) return ship.roomAt(anchor) ?? null;
  }
  return null;
}

function roomAtPoint(p: Pt | null): Room | null {
  if (!p) return null;
  return ship.roomAt(cellAt(p)) ?? null;
}
function hoveredMachine(): MachineInst | undefined {
  if (!mouse) return undefined;
  return ship.machineAt(cellAt(mouse));
}
/** Target of the shape being dragged, null for freeform and single-edge tools. */
function currentTarget(): ShapeTarget | null {
  if (!stroke || !stroke.shape || stroke.shape === 'brush' || stroke.shape === 'free') return null;
  return shapeTarget(stroke.shape, stroke.start, stroke.cur, opts);
}
function nearestChunk(p: Pt): number | null {
  let best: number | null = null;
  let bestD = 1.5;
  for (const c of sim.chunks) {
    const d = Math.hypot(c.x - p[0], c.y - p[1]);
    if (d < bestD) { bestD = d; best = c.id; }
  }
  return best;
}

/** Rotate the machine under the pointer by 45°. */
function rotateHovered(): void {
  const m = hoveredMachine();
  if (!m) { flashMsg('Hold the pointer over a machine, then press R.'); return; }
  const before = ship.toJSON();
  ship.setFacing(m.anchor, m.facing + 1);
  commit(before);
  flashMsg(`${MACHINES[m.type].name} rotated.`);
}
function cycleHovered(): void {
  const m = hoveredMachine();
  if (!m) { flashMsg('Hold the pointer over a machine, then press E.'); return; }
  const next = MACHINE_STATES[(MACHINE_STATES.indexOf(m.state) + 1) % MACHINE_STATES.length];
  const before = ship.toJSON();
  ship.setState(m.anchor, next);
  commit(before);
  flashMsg(`${MACHINES[m.type].name}: ${stateLabel(next)}.`);
}

/** Length of a list of edges in meters (one square side = 1.4 m). */
function lengthMeters(edges: string[]): number {
  return edges.reduce((s, k) => {
    const [a, b] = edgeWorld(k);
    return s + Math.hypot(b[0] - a[0], b[1] - a[1]);
  }, 0) * 1.4;
}

// ---------- Input ----------
function worldFromEvent(e: MouseEvent): Pt {
  const rect = canvas.getBoundingClientRect();
  return renderer.screenToWorld(cam, e.clientX - rect.left, e.clientY - rect.top);
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  const p = worldFromEvent(e);
  mouse = p;
  if (relocating && e.button !== 1) {
    if (e.button === 2) { relocating = null; flashMsg('Relocation cancelled.'); refreshUi(); }
    else relocateTo(cellAt(p));
    return;
  }
  if (e.button === 1 || e.button === 2) {
    pan = { sx: e.clientX, sy: e.clientY, cx: cam.x, cy: cam.y };
    canvas.classList.add('pan');
    return;
  }
  if (e.button !== 0) return;
  if (tool === 'select') {
    const crew = crewAt(p);
    if (crew) {
      selectedCrew = crew.id;
      selectedCell = null;
      selectedMachine = null;
      refreshUi();
      return;
    }
    const iconRoom = roomIconAt(p);
    if (iconRoom) {
      selectedCell = iconRoom.anchor;
      selectedCrew = null;
      selectedMachine = null;
      refreshUi();
      return;
    }
    const room = roomAtPoint(p);
    selectedCell = room ? cellAt(p) : null;
    selectedCrew = null;
    selectedMachine = ship.machineAt(cellAt(p))?.anchor ?? null;
    refreshUi();
    return;
  }
  if (tool === 'airlock') {
    // An airlock door is a crew order (SM6 phase 7); with no crew left it is made at once by construct
    const edge = nearestEdge(p[0], p[1]);
    const on = !ship.airlockDoors.has(edge);
    if (on && !ship.airlockAllowed(edge)) flashMsg('An airlock door needs an interior edge or a plated hull edge, with no machine on it.');
    else {
      const before = ship.toJSON();
      const rev = ship.revision;
      construct(on ? 'build' : 'decon', 'airlockDoor', edge);
      if (ship.revision !== rev) commit(before);
    }
    dirty = true;
    return;
  }
  if (tool === 'machine' || tool === 'machine-remove') {
    machineAction(p);
    dirty = true;
    return;
  }
  if (tool === 'grab') {
    const id = nearestChunk(p);
    if (id === null) { flashMsg('No ice chunk within reach here.'); return; }
    const chunk = sim.chunks.find((c) => c.id === id)!;
    const roster = ship.crewState;
    const cell = nearestFloorCell(chunk.x, chunk.y);
    if (!roster || !crewAlive() || !cell) {
      // Nobody to haul it: the ice goes into the hangar at once
      const liters = grabChunkAt(sim, p);
      flashMsg(`+${liters} L ice in the hangar.`);
      afterSimChange();
      return;
    }
    if (roster.jobs.some((j) => j.kind === 'haul' && j.chunk === id)) { flashMsg('A crew member is already hauling that chunk.'); return; }
    addJob(roster.jobs, { kind: 'haul', cell, to: null, chunk: id });
    flashMsg(`Haul queued: ${chunk.liters} L ice.`);
    afterSimChange();
    return;
  }
  if (tool === 'repair') {
    const edge = nearestBreach(p);
    if (edge) { queueBreachRepair(edge); return; }
  }
  const remove = tool === 'floor-remove' || tool === 'wall-remove' || tool === 'hull-remove' || tool === 'repair' || e.shiftKey;
  stroke = {
    tool,
    shape: isShapeTool() ? shape : null,
    remove,
    before: ship.toJSON(),
    rev: ship.revision,
    start: p,
    cur: p,
    last: p,
    edges: new Set(),
  };
  if (tool === 'door') construct('build', 'door', nearestEdge(p[0], p[1]));
  else if (tool === 'door-remove') construct('decon', 'door', nearestEdge(p[0], p[1]));
  else if (isCellTool() && shape === 'brush') paintAt(p, remove);
  else if (isWallTool() && shape === 'free') stroke.edges.add(nearestEdge(p[0], p[1]));
  dirty = true;
});
canvas.addEventListener('pointermove', (e) => {
  if (pan) {
    cam.x = pan.cx - (e.clientX - pan.sx) / cam.scale;
    cam.y = pan.cy - (e.clientY - pan.sy) / cam.scale;
    mouse = worldFromEvent(e);
    dirty = true;
    return;
  }
  const p = worldFromEvent(e);
  mouse = p;
  if (stroke) {
    if (stroke.shape === 'brush' && isCellTool()) sampleAlong(stroke.last, p, (q) => paintAt(q, stroke!.remove));
    else if (stroke.shape === 'free') sampleAlong(stroke.last, p, (q) => stroke!.edges.add(nearestEdge(q[0], q[1])));
    stroke.last = p;
    stroke.cur = p;
  }
  dirty = true;
  updateStatus();
});
function endPointer(): void {
  if (pan) { pan = null; canvas.classList.remove('pan'); return; }
  if (!stroke) return;
  const st = stroke;
  stroke = null;
  if (st.shape === 'free') {
    // A hull tool drawn as a line plates or strips hull edges, not walls (SM6 phase 2)
    if (st.tool === 'hull' || st.tool === 'hull-remove') applyHull([...st.edges], st.remove);
    else applyWalls([...st.edges], st.remove);
  } else if (st.shape && st.shape !== 'brush') {
    let target = shapeTarget(st.shape, st.start, st.cur, opts);
    // A single click on a line places one edge
    if (target.edges && !target.edges.length) target = { edges: [nearestEdge(st.start[0], st.start[1])] };
    applyTarget(st.tool, target, st.remove);
  }
  if (ship.revision !== st.rev) commit(st.before);
  dirty = true;
  updateStatus();
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', () => { if (!stroke && !pan) { mouse = null; dirty = true; } });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
  const [wx, wy] = renderer.screenToWorld(cam, sx, sy);
  cam.scale = Math.max(3, Math.min(120, cam.scale * Math.exp(-e.deltaY * 0.0015)));
  cam.x = wx - (sx - renderer.w / 2) / cam.scale;
  cam.y = wy - (sy - renderer.h / 2) / cam.scale;
  dirty = true;
  updateStatus();
}, { passive: false });

// Keys: one list of actions (src/ui/keybindings.ts), saved in the browser
let keyMap: KeyMap = loadKeyMap(localStorage);
/** Action waiting for a new key in the Controls window, or null */
let rebinding: string | null = null;
window.addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement;
  if (target.tagName === 'INPUT' || target.tagName === 'SELECT') return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (mod) return;
  if (rebinding !== null) { e.preventDefault(); finishRebind(e.key); return; }
  if (e.key === 'Escape') { relocating = null; stroke = null; selectedCell = null; selectedCrew = null; $('help').hidden = true; refreshUi(); return; }
  const id = actionForKey(keyMap, e.key);
  if (id === undefined) return;
  if (id === 'pause') e.preventDefault();
  runAction(id);
});

function runAction(id: string): void {
  if (id.startsWith('tool.')) { setTool(id.slice(5) as ToolId); return; }
  switch (id) {
    case 'pause': togglePause(); return;
    case 'speed1': setSpeed(0); return;
    case 'speed3': setSpeed(1); return;
    case 'speed9': setSpeed(2); return;
    case 'speed15': setSpeed(3); return;
    case 'view': cycleView(); return;
    case 'center': centerShip(); return;
    case 'help': toggleHelp(); return;
    case 'rect': setTool('floor'); shape = 'rect'; refreshUi(); return;
    case 'rotate':
      if (relocating) relocating = { ...relocating, facing: (relocating.facing + 1) % 8 };
      else rotateHovered();
      return;
    case 'state': cycleHovered(); return;
    case 'brushDown': setBrush(BRUSH_SIZES.findIndex((b) => b.id === brushSize) - 1); return;
    case 'brushUp': setBrush(BRUSH_SIZES.findIndex((b) => b.id === brushSize) + 1); return;
    case 'grid': gridOn = !gridOn; dirty = true; flashMsg(gridOn ? 'Grid shown.' : 'Grid hidden.'); return;
    case 'breach': if (debugOn) breakHull(); return;
    case 'seal': if (debugOn) sealHull(); return;
    case 'cutRandom': if (debugOn) cutCable(); return;
  }
}

/** Sets the key of the action being rebound. Modifier keys are ignored; Escape cancels. */
function finishRebind(key: string): void {
  if (key !== 'Escape' && key.length !== 1) return;
  const id = rebinding!;
  rebinding = null;
  if (key !== 'Escape') {
    const clash = clashOf(keyMap, id, key);
    if (clash !== null) {
      const other = ACTIONS.find((a) => a.id === clash)?.name ?? clash;
      const swap = window.confirm(`"${keyLabel(normaliseKey(key))}" is used by "${other}".\n\nOK: swap the two keys.\nCancel: "${other}" loses its key.`);
      assignKey(keyMap, id, key, swap);
    } else {
      assignKey(keyMap, id, key, false);
    }
    saveKeyMap(keyMap, localStorage);
  }
  renderKeySettings();
  refreshUi();
}

/** The key list in the Controls window: click a key to change it. */
function renderKeySettings(): void {
  const groups = [...new Set(ACTIONS.map((a) => a.group))];
  $('key-settings').innerHTML = groups.map((g) => `<div class="sub">${g}</div><table class="keys">${
    ACTIONS.filter((a) => a.group === g).map((a) =>
      `<tr><td>${a.name}</td><td><button data-rebind="${a.id}">${rebinding === a.id ? 'press a key…' : keyLabel(keyMap[a.id])}</button></td></tr>`,
    ).join('')
  }</table>`).join('');
}
$('key-settings').addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-rebind]');
  if (!el) return;
  rebinding = el.dataset.rebind!;
  renderKeySettings();
});
$('keys-reset').onclick = () => {
  keyMap = defaultKeyMap();
  rebinding = null;
  saveKeyMap(keyMap, localStorage);
  renderKeySettings();
  refreshUi();
};

/** Speed 1×, 3×, 9× or 15×. Picking a speed while paused also starts the simulation. */
function setSpeed(i: number): void {
  speedIdx = i;
  if (paused) togglePause();
  refreshUi();
}


function breakHull(): void {
  const e = breachRandom(ship, sim);
  flashMsg(e ? 'Breach in the hull: air is escaping. Repair it with the Repair tool.' : 'No hull to breach.');
  afterSimChange();
  dirty = true;
}
function sealHull(): void {
  sealBreaches(sim);
  flashMsg('All breaches sealed.');
  afterSimChange();
  dirty = true;
}
function cutCable(): void {
  const k = cutRandomCable(ship);
  flashMsg(k ? 'A cable was cut. Power may not reach everything.' : 'No intact cable to cut.');
  store();
  afterSimChange();
  dirty = true;
}
function cycleView(): void {
  viewMode = VIEWS[(VIEWS.findIndex((v) => v.id === viewMode) + 1) % VIEWS.length].id;
  refreshUi();
}

function centerShip(): void {
  if (!ship.floor.size) return;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const k of ship.floor) {
    const [x, y] = centroid(...parseCell(k));
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  cam.x = (minX + maxX) / 2;
  cam.y = (minY + maxY) / 2;
  cam.scale = Math.max(3, Math.min(60, Math.min((renderer.w - 40) / (maxX - minX + 4), (renderer.h - 200) / (maxY - minY + 4))));
  dirty = true;
}

// ---------- Interface ----------
function setTool(id: ToolId): void {
  relocating = null;
  tool = id;
  stroke = null;
  refreshUi();
}
function setBrush(i: number): void {
  brushSize = BRUSH_SIZES[Math.max(0, Math.min(BRUSH_SIZES.length - 1, i))].id;
  refreshUi();
}
function toggleHelp(): void { $('help').hidden = !$('help').hidden; }

renderKeySettings();
const TOOL_GROUPS: [string, ToolId[]][] = [
  ['Structure', ['floor', 'floor-remove', 'wall', 'wall-remove', 'door', 'door-remove', 'airlock', 'hull', 'hull-remove']],
  ['Machines', ['machine', 'machine-remove']],
  ['Networks', ['cable', 'pipe', 'co2pipe']],
  ['Tools', ['select', 'repair', 'grab', 'cut']],
];
$('tool-list').innerHTML = TOOL_GROUPS.map(([name, ids]) => `<div class="sub">${name}</div>` + ids.map((id) => {
  const t = TOOLS.find((x) => x.id === id)!;
  return `<button data-tool="${t.id}"><span class="sw" style="background:${t.color}"></span>${t.name}<kbd>${keyLabel(keyMap['tool.' + t.id])}</kbd></button>`;
}).join('')).join('');
$('brush-list').innerHTML = BRUSH_SIZES.map((b) => `<button data-brush="${b.id}">${b.label}</button>`).join('');
document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool as ToolId)));
document.querySelectorAll<HTMLButtonElement>('[data-brush]').forEach((b) => (b.onclick = () => setBrush(BRUSH_SIZES.findIndex((x) => x.id === b.dataset.brush))));

const shapeSelect = $('shape-select') as HTMLSelectElement;
shapeSelect.onchange = () => { shape = shapeSelect.value as ShapeKind; refreshUi(); };
let shapeListKey = '';
function buildShapeSelect(): void {
  const list = shapesForTool();
  const key = list.join(',');
  if (key !== shapeListKey) {
    shapeListKey = key;
    shapeSelect.innerHTML = list.length
      ? SHAPE_GROUPS.map((g) => {
        const items = list.filter((s) => SHAPES[s].group === g);
        return items.length ? `<optgroup label="${g}">${items.map((s) => `<option value="${s}">${SHAPES[s].name}</option>`).join('')}</optgroup>` : '';
      }).join('')
      : '<option value="">– (not for this tool)</option>';
  }
  shapeSelect.value = isShapeTool() ? shape : '';
  shapeSelect.disabled = !isShapeTool();
}
let shapeOptsKey = '';
function buildShapeOpts(): void {
  const el = $('shape-opts');
  const fields = OPT_FIELDS[shape] ?? [];
  const key = `${shape}`;
  if (key !== shapeOptsKey) {
    shapeOptsKey = key;
    el.innerHTML = fields.map((f) => {
      if (f.options) {
        const opts2 = f.options.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
        return `<label class="opt"><span>${f.label}</span><select data-opt="${f.key}">${opts2}</select></label>`;
      }
      return `<label class="opt"><span>${f.label}</span><input type="number" data-opt="${f.key}" min="${f.min}" max="${f.max}" step="${f.step}"></label>`;
    }).join('');
    el.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-opt]').forEach((input) => {
      input.onchange = () => {
        const k = input.dataset.opt as OptKey;
        const raw = input.value;
        const next = k === 'horizontalFirst' ? raw === 'true' : Number(raw);
        opts = { ...opts, [k]: next };
        refreshUi();
      };
    });
  }
  // Keep the displayed values in step with the options
  el.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-opt]').forEach((input) => {
    const k = input.dataset.opt as OptKey;
    input.value = String(opts[k]);
  });
  el.hidden = fields.length === 0;
}

const machineSelect = $('machine-select') as HTMLSelectElement;
machineSelect.innerHTML = Object.values(MACHINES).map((m) => `<option value="${m.id}">${m.name} → ${m.roomType}</option>`).join('');
machineSelect.value = machineId;
machineSelect.onchange = () => { machineId = machineSelect.value; refreshUi(); };

$('undo').onclick = undo;
$('redo').onclick = redo;
/** A copy of a ship with no crew, plans or orders: a new game on the same build (SM6 phase 11). */
function copyWithoutCrew(s: Ship): Ship {
  const c = Ship.fromJSON(s.toJSON());
  c.crewState = null;
  c.orders.clear();
  return c;
}

/**
 * Starts a new game (SM6 phase 11, spec §4.1): builds the ship, a new crew on the seed, and the director and scenario.
 * Undo and redo are cleared: the new game cannot be undone into the old one.
 */
function startNewGame(c: NewGameChoice): void {
  ship = c.ship === 'example' ? createDefaultShip() : c.ship === 'current' ? copyWithoutCrew(ship) : new Ship();
  const rng = seeded(c.seed);
  sim = createSim(ship, rng); // creates the new crew on the bunks
  const roster = ship.crewState!;
  roster.director = freshDirector(c.difficulty, c.mode === 'survive');
  roster.scenario = freshScenario(c.mode, c.seed, c.difficulty);
  sim = createSim(ship, rng); // the director and scenario are now on the roster
  writeLog(sim, {
    cat: 'system', sev: 'info', title: 'New game',
    text: c.mode === 'survive' ? `Survive ${GOAL_DAYS} days on ${c.difficulty}. Seed ${c.seed}.` : `Free build. Seed ${c.seed}.`,
  });
  undoStack.length = 0;
  redoStack.length = 0;
  resetAlerts();
  reportRev = -1;
  selectedCell = null;
  summaryShown = false;
  paused = true;
  speedIdx = 0;
  store();
  lastReport = previewReport(); // the panels show the new ship at once, not the old game until the first step
  refreshUi();
  centerShip();
}

$('new').onclick = () => openNewGame($('modal'), ship.floor.size > 0, startNewGame, () => {});

/** Shows the summary once a run has a result (SM6 phase 11). A won run that continued is not shown again. */
function checkResult(): void {
  const s = ship.crewState?.scenario;
  if (!s?.result || summaryShown || (s.result.kind === 'won' && s.continued)) return;
  summaryShown = true;
  paused = true;
  reportRev = -1;
  refreshUi();
  showSummary();
}

/** The first-time hints whose mechanic is on the ship now (SM6 phase 12, spec §4.2). */
function hintChecks(now: number): void {
  const rep = lastReport;
  if (!rep) return;
  const ids: HintId[] = [];
  const s = ship.crewState?.scenario;
  if (!paused && s?.mode === 'survive' && !s.result) ids.push('start');
  if (sim.breaches.length) ids.push('breach');
  if (rep.vacuum.length) ids.push('vacuum');
  if (Object.keys(sim.fire).length) ids.push('fire');
  if (ship.machineList().some((m) => ship.conditionOf(m.anchor) <= BROKEN_AT)) ids.push('broken');
  if ([...rep.issues.values()].some((i) => i.text.includes('shed because the power is short'))) ids.push('power');
  if (sim.director.history.some((h) => h.id === 'dieoff')) ids.push('dieoff');
  const lockers = ship.machineList().filter((m) => m.type === 'anzugspind');
  if (lockers.length && lockers.every((m) => (sim.lockers[m.anchor]?.length ?? 0) === 0)) ids.push('suit');
  hints.trigger(ids, now);
  hints.tick(now);
}

function closeModal(): void {
  const m = $('modal');
  m.hidden = true;
  m.innerHTML = '';
  m.onclick = null;
}

function showSummary(): void {
  const s = ship.crewState!.scenario!;
  const m = $('modal');
  m.hidden = false;
  m.innerHTML = summaryHtml({
    scenario: s,
    crewAlive: sim.crew.filter(isAlive).length,
    crewTotal: sim.crew.length,
    events: sim.director.history.length,
    log: sim.log,
    time: (t) => formatTime(t).full,
  });
  m.onclick = (e: MouseEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-keep]')) {
      s.continued = true;
      store();
      closeModal();
      flashMsg('Keep playing: the goal is reached, the events go on.');
      refreshUi();
    } else if (t.closest('[data-look]')) {
      closeModal();
    } else if (t.closest('[data-newgame]')) {
      openNewGame(m, ship.floor.size > 0, startNewGame, () => {});
    }
  };
}

/** The day text of the resource bar: the goal in survive runs (SM6 phase 11). */
function dayLabel(): string {
  const s = ship.crewState?.scenario;
  const day = Math.floor(sim.time / DAY_SECONDS) + 1;
  if (!s || s.mode !== 'survive') return formatTime(sim.time).full;
  if (s.result?.kind === 'won') return `Day ${day} · goal reached ✓`;
  if (s.result) return `Day ${day} · lost`;
  return `Day ${day} / ${s.goalDays}`;
}

/** The share of the goal reached in a running survive run (null in build mode). */
function goalProgress(): number | undefined {
  const s = ship.crewState?.scenario;
  if (!s || s.mode !== 'survive') return undefined;
  return Math.min(1, sim.time / DAY_SECONDS / s.goalDays);
}
$('example').onclick = () => { replaceShip(createDefaultShip()); centerShip(); };
$('export').onclick = () => {
  const blob = new Blob([JSON.stringify(ship.toJSON(), null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'schiff.json';
  a.click();
  URL.revokeObjectURL(a.href);
};
$('import').onclick = () => $('file').click();
($('file') as HTMLInputElement).onchange = async (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    replaceShip(Ship.fromJSON(JSON.parse(await file.text())));
    centerShip();
  } catch (err) {
    alert(`Import failed: ${(err as Error).message}`);
  }
};
// Crew panel: tabs and close button (one listener, so it survives the panel being redrawn)
$('crew-panel').addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tab],[data-close],[data-cancel],[data-allparts],[data-injure]');
  if (!el) return;
  if (el.dataset.close !== undefined) { selectedCrew = null; refreshUi(); return; }
  if (el.dataset.allparts !== undefined) { showAllParts = !showAllParts; renderCrewPanel(); return; }
  if (el.dataset.injure !== undefined) {
    // Debug: 0.4 damage to a random outer part of this crew member (SM6 phase 4)
    const who = sim.crew.find((x) => x.id === Number(el.dataset.injure));
    if (who) { injureRandomOuter(who.body, Math.random); renderCrewPanel(); }
    return;
  }
  if (el.dataset.cancel !== undefined) { cancelJob(Number(el.dataset.cancel)); return; }
  crewTab = el.dataset.tab as typeof crewTab;
  renderCrewPanel();
});
$('crew-panel').addEventListener('change', (e) => {
  const el = e.target as HTMLSelectElement;
  if (!el.dataset.prio) return;
  const c = sim.crew.find((x) => x.id === selectedCrew);
  if (c) c.priority[el.dataset.prio as JobKind] = Number(el.value);
});
document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => (b.onclick = () => {
  const v = b.dataset.speed!;
  if (v === 'pause') togglePause(); else setSpeed(SPEEDS.indexOf(Number(v)));
}));
$('view-btn').onclick = cycleView;
$('breach-btn').onclick = breakHull;
$('seal-btn').onclick = sealHull;
$('debug-btn').onclick = toggleDebug;
$('cut-btn').onclick = cutCable;
$('help-btn').onclick = toggleHelp;
$('help-close').onclick = toggleHelp;

// Sound effects (see ui/sound.ts): the mute button, the volume slider, a click for every button, and the
// audio context started by the first press (browsers allow sound only after one)
let soundLastId: number | null = null;
function refreshSoundControls(): void {
  const p = soundPrefs();
  $('sound-btn').textContent = p.muted ? 'Sound: off' : 'Sound: on';
  ($('sound-vol') as HTMLInputElement).value = String(Math.round(p.volume * 100));
}
initSound(localStorage);
refreshSoundControls();
$('sound-btn').onclick = () => { setSoundPrefs({ muted: !soundPrefs().muted }, localStorage); refreshSoundControls(); };
$('sound-vol').oninput = (e) => { setSoundPrefs({ volume: Number((e.target as HTMLInputElement).value) / 100 }, localStorage); };
window.addEventListener('pointerdown', () => unlockSound());
window.addEventListener('keydown', () => unlockSound());
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (b && !b.disabled) playSound('click');
});

// The side panels start below the top bar, whatever its height (it wraps on narrow windows)
const topbar = $('topbar');
const placePanels = (): void => {
  document.documentElement.style.setProperty('--top', `${topbar.offsetHeight + 50}px`);
};
new ResizeObserver(placePanels).observe(topbar);
placePanels();

function refreshUi(): void {
  ensureShape();
  document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
  document.querySelectorAll<HTMLButtonElement>('[data-brush]').forEach((b) => {
    b.classList.toggle('on', b.dataset.brush === brushSize);
    b.disabled = !(isCellTool() && shape === 'brush');
  });
  buildShapeSelect();
  buildShapeOpts();
  ($('undo') as HTMLButtonElement).disabled = undoStack.length === 0;
  ($('redo') as HTMLButtonElement).disabled = redoStack.length === 0;
  machineSelect.disabled = tool !== 'machine';
  document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => {
    const v = b.dataset.speed!;
    b.disabled = scenarioLost();
    b.classList.toggle('on', v === 'pause' ? paused : !paused && Number(v) === SPEEDS[speedIdx]);
    b.title = v === 'pause' ? `Pause (${keyLabel(keyMap.pause)})` : `Speed ${v}× (${keyLabel(keyMap[`speed${v}`])})`;
  });
  $('view-btn').textContent = `View: ${VIEWS.find((v) => v.id === viewMode)!.name}`;
  renderInfo();
  updateStatus();
  renderPanels();
  dirty = true;
}

const STATE_NAMES: Record<string, string> = { awake: 'awake', asleep: 'asleep', unconscious: 'unconscious' };
const CONDITION_NAMES: Record<string, string> = {
  decompression: 'decompression',
  malnourished: 'malnourished', dehydrated: 'dehydrated', suffocation: 'suffocation', poisoning: 'oxygen poisoning', sleepDeprived: 'sleep deprived',
};

function simHtml(): string {
  const r = lastReport;
  if (!r) return '';
  const days = (d: number) => (Number.isFinite(d) ? `${d.toFixed(0)} days` : 'unlimited');
  const shown = r.warnings.slice(0, 8).map((w) => `<div class="warn">⚠ ${w}</div>`).join('');
  const more = r.warnings.length > 8 ? `<div class="warn">… ${r.warnings.length - 8} more</div>` : '';
  const pct = (x: number) => `${Math.round(x * 100)} %`;
  const crewRows = r.crewInfo.map((c) => `<tr><td>${c.name}</td><td>${STATE_NAMES[c.state] ?? c.state}</td><td>${pct(c.food)} · ${pct(c.water)} · ${pct(c.rest)}</td><td>${c.conditions.map((k) => CONDITION_NAMES[k] ?? k).join(', ')}</td></tr>`).join('');
  const corpseRows = r.corpseInfo.map((k) => `<tr><td>${k.name}</td><td colspan="3">corpse · ${k.decay}</td></tr>`).join('');
  return `<hr class="sep-line">
    <h3>Simulation · Day ${r.day}</h3>
    <table>
      <tr><td>Crew</td><td>${r.crew} alive${r.corpses ? ` · ${r.corpses} corpse(s)` : ''}</td></tr>
      <tr><td>Power</td><td>${r.supplyMW.toFixed(0)} / ${r.demandMW.toFixed(0)} MW</td></tr>
      <tr><td>O2 avg</td><td>${r.avgO2.toFixed(1)} kPa</td></tr>
      <tr><td>CO2 avg</td><td>${r.avgCO2.toFixed(2)} kPa</td></tr>
      <tr><td>Water</td><td>${r.water.toFixed(0)} L · ${days(r.waterDays)}</td></tr>
      <tr><td>Wastewater</td><td>${r.wastewater.toFixed(0)} L</td></tr>
      <tr><td>Ice in hangar</td><td>${r.ice.toFixed(0)} L</td></tr>
      <tr><td>Biomass</td><td>${r.biomass.toFixed(0)}</td></tr>
      <tr><td>Food</td><td>${r.food.toFixed(0)} · ${days(r.foodDays)}</td></tr>
      <tr><td>Ice chunks in reach</td><td>${r.chunks}</td></tr>
      <tr><td>Random events</td><td>${sim.director.enabled ? 'on' : 'off'}${sim.director.active.length ? ' · ' + sim.director.active.length + ' running' : ''}</td></tr>
      <tr><td>Jobs</td><td>${r.openJobs} open · ${r.buried} buried · ${r.jettisoned} jettisoned</td></tr>
      ${r.contaminated ? `<tr><td>Contamination</td><td>${r.contaminated} triangle(s)</td></tr>` : ''}
    </table>${crewRows || corpseRows ? `<table class="crew"><tr><td><b>Name</b></td><td><b>State</b></td><td><b>Food · water · rest</b></td><td><b>Conditions</b></td></tr>${crewRows}${corpseRows}</table>` : ''}${shown}${more}`;
}

// ---------- Crew panel ----------
/** The crew member the crew panel shows (by crew id), or null when the panel is closed */
let selectedCrew: number | null = null;
let crewTab: 'physiology' | 'needs' | 'jobs' = 'needs';

/** The living crew member under point p (within 0.6 squares of their triangle), if any. */
function crewAt(p: Pt): CrewMember | undefined {
  let best: CrewMember | undefined;
  let bestD = 0.6;
  for (const c of sim.crew) {
    if (!isAlive(c)) continue;
    const [x, y] = centroid(...parseCell(c.cell));
    const d = Math.hypot(x - p[0], y - p[1]);
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}

/** Physiology tab: all parts, or only the injured ones (the default) (SM6 phase 4). */
let showAllParts = false;
const pct = (x: number): string => `${Math.round(Math.max(0, Math.min(1, x)) * 100)} %`;

function describeAction(c: CrewMember): string {
  if (c.state === 'dead') return 'dead';
  if (c.state === 'unconscious') return 'unconscious';
  const a = c.action;
  if (!a) return 'idle';
  if (a.kind === 'walk') {
    if (a.goal === 'bunk') return 'walking to the bunk';
    return a.goal === 'sickbay' ? 'walking to the sickbay' : 'walking to breathable air';
  }
  if (a.kind === 'eat') return 'eating';
  if (a.kind === 'drink') return 'drinking';
  if (a.kind === 'treat') return `being treated in the sickbay (${injured(c.body) ? 'injuries' : 'fever'})`;
  if (a.kind === 'job') {
    const j = ship.crewState?.jobs.find((x) => x.id === a.jobId);
    if (!j) return 'job';
    return `${JOB_NAMES[j.kind]}, ${j.stage === 0 ? 'first' : 'second'} stage`;
  }
  if (a.kind === 'order') {
    const o = ship.orders.get(a.id);
    return o ? `${o.mode === 'build' ? 'building' : 'taking down'} a ${ORDER_NAMES[o.what]}` : 'order';
  }
  if (a.kind === 'suit') return a.mode === 'don' ? 'putting on a suit' : 'returning a suit';
  return a.bunk ? 'sleeping in the bunk' : 'sleeping on the floor';
}

function crewTabHtml(c: CrewMember): string {
  if (crewTab === 'jobs') return jobsTabHtml(c);
  if (crewTab === 'physiology') {
    const cap = capacities(c.body);
    const caps: [string, number][] = [
      ['Moving', cap.moving], ['Manipulation', cap.manipulation], ['Breathing', cap.breathing],
      ['Sight', cap.sight], ['Hearing', cap.hearing], ['Eating', cap.eating], ['Talking', cap.talking],
      ['Digestion', cap.digestion], ['Blood pumping', cap.bloodPumping], ['Blood filtration', cap.bloodFiltration],
      ['Consciousness', cap.consciousness], ['Immunity', immunity(c.body)],
    ];
    const pn = pain(c.body);
    const painColour = pn >= 0.6 ? 'var(--danger)' : pn >= 0.25 ? 'var(--warn)' : '';
    const capRows = caps.map(([n, v]) => `<tr><td>${n}</td><td>${pct(v)}</td></tr>`).join('')
      + `<tr><td>Pain</td><td style="color:${painColour}">${pct(pn)}</td></tr>`;
    // Injuries first: parts that are hurt, missing or replaced, worst first (SM6 phase 4)
    const hurtParts = PARTS.filter((p) => c.body[p.id].missing || c.body[p.id].replacement || c.body[p.id].health < 1)
      .sort((a, b) => efficiency(c.body, a.id) - efficiency(c.body, b.id));
    const shown = showAllParts ? PARTS : hurtParts;
    const partRows = shown.map((p) => {
      const e = efficiency(c.body, p.id);
      const cls = e === 0 ? 'lost' : e < 1 ? 'hurt' : '';
      const cause = c.body[p.id].cause ? `<span style="color:var(--dim)">${c.body[p.id].cause}</span>` : '';
      return `<tr class="${cls}"><td>${partName(p.id)}${p.vital ? ' ♥' : ''}</td><td>${cause}</td><td>${pct(e)}</td></tr>`;
    }).join('');
    const none = !showAllParts && !hurtParts.length ? '<p style="color:var(--dim)">No injuries.</p>' : '';
    const debugBtn = debugOn ? `<button data-injure="${c.id}">Injure (test)</button>` : '';
    return `<table>${capRows}</table><h3>${showAllParts ? 'Body parts' : 'Injuries'}</h3>${none}<table>${partRows}</table>
      <p><button data-allparts="1">${showAllParts ? 'Show injuries only' : 'Show all parts'}</button> ${debugBtn}</p>
      <p>♥ = vital part: losing it is death.</p>`;
  }
  const bar = (label: string, v: number) =>
    `<div class="bar"><span>${label}</span><div class="track"><i style="width:${Math.round(v * 100)}%"></i></div><b>${pct(v)}</b></div>`;
  const conds = c.conditions.length
    ? c.conditions.map((x) => `<tr><td>${CONDITION_NAMES[x.id] ?? x.id}</td><td>${pct(x.severity)}</td></tr>`).join('')
    : '<tr><td colspan="2">none</td></tr>';
  const room = ship.roomAt(c.cell)?.type ?? '—';
  const suitFrac = c.suit ? Math.min(1, c.suit.air / SUIT_O2) : 0;
  const suitBar = c.suit
    ? `<div class="bar"><span>Suit air</span><div class="track"><i style="width:${Math.round(suitFrac * 100)}%;background:${c.suit.air < SUIT_RETURN_AT * SUIT_O2 ? '#ffb86b' : '#7fd6ff'}"></i></div><b>${pct(suitFrac)}</b></div>`
    : '';
  return `${bar('Food', c.food)}${bar('Water', c.water)}${bar('Rest', c.rest)}${suitBar}
    <h3>Now</h3>
    <table>
      <tr><td>Doing</td><td>${describeAction(c)}</td></tr>
      <tr><td>Room</td><td>${room}</td></tr>
      <tr><td>Bunk</td><td>${c.bunk ? 'yes' : 'none'}</td></tr>
      <tr><td>Wearing</td><td>${c.suit ? 'EVA suit' : 'nothing'}</td></tr>
    </table>
    <h3>Conditions</h3>
    <table>${conds}</table>`;
}

function renderCrewPanel(): void {
  const panel = $('crew-panel');
  const c = selectedCrew === null ? undefined : sim.crew.find((x) => x.id === selectedCrew);
  if (selectedCrew !== null && !c) selectedCrew = null;
  panel.hidden = !c;
  if (!c) return;
  const tab = (id: 'physiology' | 'needs' | 'jobs', label: string) =>
    `<button data-tab="${id}" class="${crewTab === id ? 'on' : ''}">${label}</button>`;
  const state = c.state === 'dead' ? 'Dead' : (STATE_NAMES[c.state] ?? c.state);
  panel.innerHTML = `<div class="tabs">${tab('physiology', 'Physiology')}${tab('needs', 'Needs')}${tab('jobs', 'Jobs')}<button data-close class="close" title="Close">×</button></div>
    <div class="name">${c.name}</div>
    <div class="sub">${state}</div>
    ${crewTabHtml(c)}`;
}

/** Hull and pressure rows of the room panel (SM6 phase 2). */
/** Airlock info (SM6 phase 7): the cycle state, the captain's cycle buttons and the hold toggle. */
function airlockHtml(ar: AirlockRoom): string {
  const st = sim.airlocks[ar.room.anchor] ?? freshAirlock();
  const sideName = (s: Side): string => beyond(ship, ar.room, sideEdge(ar, s))?.type ?? 'space';
  const phase: Record<string, string> = { idle: 'idle', pumping: 'pumping', open: 'door open', closing: 'closing' };
  const pump = ar.pumps.length ? '' : '<div class="warn">⚠ No pressure pump: the airlock cannot cycle.</div>';
  const a = ar.room.anchor;
  return `<table><tr><td>Airlock</td><td>${phase[st.phase]}${st.held ? ' · held sealed' : ''}</td></tr></table>${pump}
    <div class="upkeep"><button data-cycle="${a}" data-side="A">Cycle to ${sideName('A')}</button><button data-cycle="${a}" data-side="B">Cycle to ${sideName('B')}</button><button data-hold="${a}">${st.held ? 'Release' : 'Hold sealed'}</button></div>`;
}

function roomHullRows(room: Room): string {
  const ex = exposureOf(ship, sim.breaches).get(room.anchor);
  const hull = ex ? `<span style="color:#ff7b7b">Open to space: ${ex.open} open edge(s), ${ex.breaches} breach(es)</span>` : 'Sealed';
  const kpa = ((sim.o2[room.anchor] ?? 0) + (sim.co2[room.anchor] ?? 0)) / room.cells.length;
  const vac = kpa < VACUUM_KPA ? ' · <span style="color:#9fb0c8">vacuum</span>' : '';
  return `<tr><td>Hull</td><td>${hull}</td></tr><tr><td>Pressure</td><td>${kpa.toFixed(1)} kPa${vac}</td></tr>`;
}
/** The fire row of a room (SM6 phase 10): how many triangles burn and how strong the fire is. */
function fireRowHtml(room: Room): string {
  const burning = room.cells.filter((k) => (sim.fire[k] ?? 0) > 0);
  if (!burning.length) return '';
  const strongest = Math.max(...burning.map((k) => sim.fire[k]));
  return `<tr><td>Fire</td><td class="warn">${burning.length} triangle${burning.length === 1 ? '' : 's'} burning, strongest ${Math.round(strongest * 100)} %</td></tr>`;
}

/** The seal button of a room (SM6 phase 10): closes all its doors. */
function sealHtml(room: Room): string {
  const on = ship.sealedRooms.has(room.anchor);
  return `<div class="upkeep"><button data-seal="${on ? 0 : 1}" data-anchor="${room.anchor}" title="Close all doors of this room. Crew only pass to escape or in suits.">${on ? 'Unseal doors' : 'Seal doors'}</button></div>`;
}

function renderInfo(): void {
  renderCrewPanel();
  renderCommandBar();
  const rooms = ship.rooms();
  const sel = selectedCell ? ship.roomAt(selectedCell) : undefined;
  const noDoor = rooms.filter((r) => r.doors.length === 0);
  let html = '';
  if (sel) {
    const idx = rooms.indexOf(sel) + 1;
    const machineRows = sel.machines.map((a) => {
      const m = ship.machineAt(a)!;
      const iss = lastReport?.issues.get(a);
      const power = m.state !== 'aus' && !(lastReport?.powered.has(a)) && !iss ? ' · no power' : '';
      const cond = ship.conditionOf(a);
      const living = LIVING.includes(m.type);
      const culture = living ? ` · culture ${Math.round(ship.cultureOf(a) * 100)} %` : '';
      // Electrolyser (SM6 phase 8): running state and the fill-target stepper
      const elec = m.type === 'elektrolyse';
      const target = ship.electroTarget.get(a) ?? ELECTRO_FILL_TARGET;
      // Suit locker (SM6 phase 6): the suits in it, each with its air
      const suits = sim.lockers[a] ?? [];
      const lockerRow = m.type === 'anzugspind'
        ? `<tr><td>Suits</td><td>${suits.length} of ${SUITS_PER_LOCKER} in locker${suits.length ? ` (${suits.map((v) => Math.round((v / SUIT_O2) * 100) + ' %').join(', ')})` : ''}</td></tr>`
        : '';
      // Event (SM6 phase 9): a reactor under an event shows its output
      const ev = sim.director.active.find((x) => x.id === 'reactor' && x.anchor === a && sim.director.clock < x.until);
      const hours = ev ? Math.max(1, Math.ceil((ev.until - sim.director.clock) / (DAY_SECONDS / 24))) : 0;
      const stressRow = ev
        ? `<tr><td>Event</td><td>Output ${Math.round(ev.factor * 100)} % for ${hours} more game ${hours === 1 ? 'hour' : 'hours'}${ev.stabilized ? ' (stabilized)' : ''}</td></tr>`
        : '';
      const elecRow = elec
        ? `<tr><td>Electrolyser</td><td>${sim.electroOn[a] ? 'running' : 'idle'} · fill ${Math.round(target * 100)} % <span class="upkeep"><button data-elec="-1" data-anchor="${a}">−</button><button data-elec="1" data-anchor="${a}">+</button></span></td></tr>`
        : '';
      const bar = `<div class="cbar" title="Condition"><i style="width:${Math.round(cond * 100)}%"></i></div>`;
      const buttons = crewAlive()
        ? `<button data-upkeep="maintain" data-anchor="${a}">Maintain</button>${living ? `<button data-upkeep="reseed" data-anchor="${a}">Reseed</button>` : ''}`
        : '';
      return `<tr><td>${MACHINES[m.type].name}</td><td>${stateLabel(m.state)}${power} · condition ${Math.round(cond * 100)} %${culture}</td></tr>
        <tr><td colspan="2">${bar}${buttons ? `<div class="upkeep">${buttons}</div>` : ''}</td></tr>${elecRow}${lockerRow}${stressRow}${iss ? `<tr><td colspan="2" class="warn">⚠ ${iss.text}</td></tr>` : ''}`;
    }).join('');
    html += `<h3>Room ${idx}</h3>
      <div class="name">${sel.type}</div>
      <table>
        <tr><td>Floor triangles</td><td>${sel.cells.length}</td></tr>
        <tr><td>Area</td><td>${(sel.cells.length * FIELD_AREA_M2).toFixed(0)} m²</td></tr>
        <tr><td>Doors</td><td>${sel.doors.length}</td></tr>
        ${roomHullRows(sel)}
        ${fireRowHtml(sel)}
        ${machineRows || '<tr><td>Machines</td><td>none</td></tr>'}
      </table>${sealHtml(sel)}`;
    const ar = airlockRooms(ship).find((x) => x.room.anchor === sel.anchor);
    if (ar) html += airlockHtml(ar);
    if (sel.type === 'Empty') html += '<div class="warn">⚠ No machine: the room has no type yet (tool "Place machine", key 8).</div>';
    if (sel.doors.length === 0) html += '<div class="warn">⚠ No access: the room has no door.</div>';
    html += '<hr class="sep-line">';
  }
  const breaches = sim.breaches.length;
  html += `<h3>Ship</h3><table>
    <tr><td>Floor triangles</td><td>${ship.floor.size}</td></tr>
    <tr><td>Area</td><td>${(ship.floor.size * FIELD_AREA_M2).toFixed(0)} m²</td></tr>
    <tr><td>Rooms</td><td>${rooms.length}</td></tr>
    <tr><td>Machines</td><td>${ship.machines.size}</td></tr>
    <tr><td>Cable triangles</td><td>${ship.cables.size}${ship.brokenCables.size ? ` (${ship.brokenCables.size} cut)` : ''}</td></tr>
    <tr><td>O2 pipe triangles</td><td>${ship.pipes.size}</td></tr>
    <tr><td>CO2 pipe triangles</td><td>${ship.co2Pipes.size}</td></tr>
    <tr><td>Wall edges</td><td>${ship.walls.size}</td></tr>
    <tr><td>Doors</td><td>${ship.doors.size}</td></tr>
    <tr><td>Hull edges</td><td>${ship.platedEdges().length} plated, ${ship.openEdges().length} open</td></tr>
    <tr><td>Breaches</td><td>${breaches}</td></tr></table>`;
  if (rooms.length > 1 && noDoor.length) html += `<div class="warn">⚠ ${noDoor.length} room(s) without a door</div>`;
  else if (rooms.length) html += '<div class="ok">✓ All rooms reachable through doors</div>';
  if (!ship.floor.size) html += '<p>Choose "Place floor" (2) and start painting.</p>';
  html += simHtml();
  $('info').innerHTML = html;
}

function updateStatus(): void {
  const t = TOOLS.find((x) => x.id === tool)!;
  let pos = '';
  let extra = '';
  if (mouse) {
    const [i, j, d] = pointToCell(mouse[0], mouse[1]);
    pos = ` · Square <b>(${i}, ${j})</b> triangle ${d}`;
    const m = ship.machineAt(cellKey(i, j, d));
    if (m) {
      pos += ` · ${MACHINES[m.type].name}: ${stateLabel(m.state)}, facing ${m.facing * 45}°`;
      const iss = lastReport?.issues.get(m.anchor);
      if (iss && lastReport) extra = ` · <span title="${esc(explain(ship, sim, lastReport, m.anchor).join(' '))}" style="color:#ffb86b">${iss.text}</span>`;
    }
    if (tool === 'machine') {
      const problem = ship.machineProblem(cellKey(i, j, d), machineId);
      extra = problem ? ` · <span style="color:#ff8a6d">${problem}</span>` : ' · <span style="color:#7fe0a0">fits</span>';
    }
  }
  if (flash && Date.now() < flash.until) extra = ` · <span style="color:#ffb86b">${flash.text}</span>`;
  let size = '';
  const tg = currentTarget();
  if (tg?.edges) size = ` · ${tg.edges.length} edges (${lengthMeters(tg.edges).toFixed(1)} m)`;
  else if (tg?.cells) size = ` · ${tg.cells.length} triangles`;
  else if (stroke?.shape === 'free') size = ` · ${stroke.edges.size} edges`;
  const shapeInfo = isShapeTool() ? ` · Shape: <b>${SHAPES[shape].name}</b>` : '';
  $('status').innerHTML = `<b>${t.name}</b> – ${t.hint}${shapeInfo}${pos}${extra}${size} · Zoom ${cam.scale.toFixed(0)}`;
}

// ---------- Drawing ----------
/** The view for the map (M5.5, section 3). A view picked by hand wins. In Normal, the air view shows for pipes and
 * air machines (air wins over power), the power view for cables and power-using machines. */
function autoView(): ViewMode {
  if (viewMode !== 'normal') return viewMode;
  const sel = selectedMachine ? ship.machineAt(selectedMachine) : undefined;
  if (tool === 'co2pipe') return 'co2';
  if (tool === 'pipe' || (sel && AIR_MACHINES.has(sel.type))) return 'luft';
  if (tool === 'cable' || (sel && MACHINES[sel.type].base + MACHINES[sel.type].act > 0)) return 'energie';
  return 'normal';
}
const AIR_MACHINES = new Set(['algentank', 'o2auslass', 'o2ansaug', 'co2einlass', 'co2ansaug', 'o2tank', 'co2tank', 'luftpumpe']);

/** The floor triangle nearest a point in world units: where the crew comes in to fetch an ice chunk. */
function nearestFloorCell(x: number, y: number): string {
  let best = '';
  let bestD = Infinity;
  for (const k of ship.floor) {
    const [cx, cy] = centroid(...parseCell(k));
    const d = (cx - x) ** 2 + (cy - y) ** 2;
    if (d < bestD) { bestD = d; best = k; }
  }
  return best;
}

/** Holograms (M5.5, section 5): machines to be built and relocation targets, with the crew's progress. */
function ghostList(): Ghost[] {
  const out: Ghost[] = [];
  for (const j of ship.crewState?.jobs ?? []) {
    if (!j.machine) continue;
    if (j.kind === 'build') {
      out.push({ type: j.machine, cells: machineCells(j.machine, j.cell), facing: j.facing ?? 0, progress: j.assignee === null ? 0 : Math.min(1, j.done / WORK_S.build) });
    } else if (j.kind === 'relocate' && j.to) {
      // The target ghost fills up while the machine is being set up there (stage 1)
      const progress = j.stage === 1 ? Math.min(1, j.done / WORK_S.relocate) : 0;
      out.push({ type: j.machine, cells: machineCells(j.machine, j.to), facing: j.facing ?? 0, progress });
    }
  }
  return out;
}

/** Debug tools (breach, seal, cut cable) are hidden unless the debug toggle is on (M5.5, open point 2). */
const DEBUG_KEY = 'raumschiff-dreieck:debug';
let debugOn = localStorage.getItem(DEBUG_KEY) === '1';
function applyDebug(): void {
  for (const id of ['breach-btn', 'seal-btn', 'cut-btn', 'event-select', 'event-fire']) $(id).hidden = !debugOn;
  applyEvents();
  document.querySelectorAll<HTMLElement>('[data-tool="cut"]').forEach((b) => { b.hidden = !debugOn; });
  $('debug-btn').textContent = `Debug: ${debugOn ? 'on' : 'off'}`;
  if (!debugOn && tool === 'cut') setTool('select');
}
// Events (SM6 phase 9): the director's switch, and a debug button that fires one event now
const eventSelect = $('event-select') as HTMLSelectElement;
eventSelect.innerHTML = EVENT_IDS.map((id) => `<option value="${id}">${EVENT_NAMES[id]}</option>`).join('');
function applyEvents(): void {
  $('events-btn').textContent = `Events: ${sim.director.enabled ? 'on' : 'off'}`;
}
$('events-btn').onclick = () => {
  sim.director.enabled = !sim.director.enabled;
  applyEvents();
  flashMsg(sim.director.enabled ? 'Random events on.' : 'Random events off.');
};
$('event-fire').onclick = () => {
  if (!debugOn) return;
  const id = eventSelect.value as EventId;
  flashMsg(fireEvent(ship, sim, id) ? `Event fired: ${EVENT_NAMES[id]}.` : 'That event cannot happen now.');
  afterSimChange();
};

function toggleDebug(): void {
  debugOn = !debugOn;
  localStorage.setItem(DEBUG_KEY, debugOn ? '1' : '0');
  applyDebug();
  flashMsg(debugOn ? 'Debug tools shown.' : 'Debug tools hidden.');
}

/** Looks of machines (SM6 phase 3): broken at or below BROKEN_AT; an algae tank with no culture is dead. */
function machineLooks(): Record<string, 'broken' | 'dead'> {
  const out: Record<string, 'broken' | 'dead'> = {};
  for (const m of ship.machineList()) {
    if (ship.conditionOf(m.anchor) <= BROKEN_AT) out[m.anchor] = 'broken';
    else if (m.type === 'algentank' && ship.cultureOf(m.anchor) <= 0) out[m.anchor] = 'dead';
  }
  return out;
}

/** Breach particles of the last 1.5 sim s (SM6 phase 9): the edge middle and the direction away from the ship's middle. */
function burstList(): { x: number; y: number; ang: number; age: number }[] {
  const live = (sim.bursts ?? []).filter((b) => sim.time - b.t < 1.5);
  sim.bursts = live;
  if (!live.length) return [];
  let sx = 0, sy = 0, n = 0;
  for (const k of ship.floor) { const [x, y] = squareCenter(k); sx += x; sy += y; n++; }
  const cx = n ? sx / n : 0, cy = n ? sy / n : 0;
  return live.map((b) => {
    const [[ax, ay], [bx, by]] = edgeWorld(b.edge);
    const x = (ax + bx) / 2, y = (ay + by) / 2;
    return { x, y, ang: Math.atan2(y - cy, x - cx), age: sim.time - b.t };
  });
}

/** Power tooltip line while a reactor event runs (SM6 phase 9). */
function fluctuation(): string {
  const f = sim.director.active.flatMap((x) => (x.id === 'reactor' ? [x.factor] : []))[0];
  return f === undefined ? '' : ` Reactor fluctuating: −${Math.round((1 - f) * 100)} %.`;
}

function overlay(): Overlay {
  const ov: Overlay = {
    brushCells: [], brushMode: 'add', edgePreview: [], edgeMode: 'wall', latticeMarker: null,
    hoverRoom: null, selectedRoom: null, machinePreview: null,
    roomFlags: roomFlagCache,
    openEdges: ship.openEdges(),
    vacuumRooms: lastReport?.vacuum ?? [],
    exposedRooms: lastReport?.exposed ?? [],
    mode: autoView(),
    powered: lastReport?.powered ?? NO_SET,
    unpowered: lastReport?.unpowered ?? NO_SET,
    air: (c) => levelAt(ship, sim, c, 'o2'),
    co2: (c) => levelAt(ship, sim, c, 'co2'),
    issues: lastReport?.issues ?? new Map(),
    breaches: sim.breaches,
    unstable: sim.director.active.flatMap((a) => (a.id === 'reactor' && sim.director.clock < a.until ? [{ anchor: a.anchor, factor: a.factor }] : [])),
    bursts: burstList(),
    airlockDoors: [...ship.airlockDoors],
    worn: ship.machineList().filter((m) => ship.conditionOf(m.anchor) < MAINTAIN_AT).map((m) => m.anchor),
    looks: machineLooks(),
    maintaining: sim.jobs.filter((j) => j.kind === 'maintain').map((j) => j.cell),
    fire: sim.fire,
    scorch: sim.scorch,
    sealedDoors: ship.rooms().filter((r) => ship.sealedRooms.has(r.anchor)).flatMap((r) => r.doors),
    ventOpen: [...ship.ventOpen],
    orders: [...ship.orders.values()],
    ghosts: ghostList(),
    simTime: sim.time,
    tanks: sim.tanks,
    ventOn: sim.ventOn,
    relocations: relocationMarks(),
    chunks: sim.chunks,
    crew: crewViews(),
    grid: gridOn,
    dim: dimCells(),
    corpses: sim.corpses.map((k) => ({ cell: k.cell })),
    highlightChunk: null,
    highlightCrew: selectedCrew,
  };
  if (selectedCell) ov.selectedRoom = ship.roomAt(selectedCell) ?? null;
  if (tool === 'grab' && mouse) ov.highlightChunk = nearestChunk(mouse);
  if (!mouse || pan) return ov;

  if (stroke) {
    const tg = currentTarget();
    const mode = stroke.remove ? 'remove' : 'add';
    if (tg?.cells) { ov.brushCells = tg.cells; ov.brushMode = mode; }
    else if (tg?.edges) { ov.edgePreview = tg.edges; ov.edgeMode = stroke.remove ? 'remove' : 'wall'; }
    else if (stroke.shape === 'free') { ov.edgePreview = [...stroke.edges]; ov.edgeMode = stroke.remove ? 'remove' : 'wall'; }
    else if (stroke.shape === 'brush') { ov.brushCells = brushCells(mouse, brushSize); ov.brushMode = mode; }
    return ov;
  }

  if (relocating) {
    const m = ship.machineAt(relocating.from);
    const anchor = cellAt(mouse);
    if (m) ov.machinePreview = { cells: machineCells(m.type, anchor), ok: ship.machineProblem(anchor, m.type) === null && reservedProblem(anchor, m.type) === null };
  } else if (tool === 'select') {
    ov.hoverRoom = roomAtPoint(mouse);
  } else if (tool === 'machine') {
    const anchor = cellAt(mouse);
    ov.machinePreview = { cells: machineCells(machineId, anchor), ok: ship.machineProblem(anchor, machineId) === null };
  } else if (tool === 'door' || tool === 'door-remove') {
    ov.edgeMode = tool === 'door' ? 'door' : 'remove';
    ov.edgePreview = [nearestEdge(mouse[0], mouse[1])];
  } else if (isCellTool()) {
    if (shape === 'brush') ov.brushCells = brushCells(mouse, brushSize);
    else if (SHAPES[shape].fixed) ov.brushCells = shapeTarget(shape, mouse, mouse, opts).cells ?? [];
    else if (SHAPES[shape].lines) ov.brushCells = edgesToCells([nearestEdge(mouse[0], mouse[1])]);
  } else if (isWallTool()) {
    if (shape === 'free' || SHAPES[shape].lines) {
      ov.latticeMarker = nearestLattice(mouse[0], mouse[1]);
      ov.edgePreview = [nearestEdge(mouse[0], mouse[1])];
    } else if (SHAPES[shape].fixed) {
      ov.edgePreview = boundaryEdges(shapeTarget(shape, mouse, mouse, opts).cells ?? []);
    }
  }
  return ov;
}

let lastRev = -1;
function frame(): void {
  const now = performance.now();
  hintChecks(now);
  // Sound: the first frame only notes the log's end, so a loaded game does not replay its history
  if (soundLastId === null) soundLastId = sim.log.length ? sim.log[sim.log.length - 1].id : 0;
  else soundLastId = playLogSounds(sim.log, soundLastId);
  const elapsed = Math.min(0.25, (now - lastTick) / 1000);
  lastTick = now;
  if (!paused) {
    simAcc += elapsed * SPEEDS[speedIdx];
    let steps = 0;
    while (simAcc >= DT && steps < 500) {
      crewPrev = crewNow;
      lastReport = stepSim(ship, sim, DT);
      sampleTrend(lastReport);
      crewNow = crewPositions();
      simAcc -= DT;
      steps++;
      if (ship.crewState?.scenario?.result) { simAcc = 0; break; }
    }
    if (steps >= 500) simAcc = 0;
    checkResult();
    checkAlerts();
    if (steps) {
      dirty = true;
      if (now - lastInfo > 400) { lastInfo = now; renderInfo(); updateStatus(); renderPanels(); }
    }
  } else if (ship.revision !== reportRev) {
    reportRev = ship.revision;
    lastReport = previewReport();
    renderPanels();
    dirty = true;
  }
  if (ship.revision !== lastRev) {
    lastRev = ship.revision;
    renderInfo();
    dirty = true;
  }
  // Moving parts (machines, crew, ice) animate on the sim clock: redraw about 30 times a second while it runs
  if (!paused && now - lastAnimDraw >= 1000 / 30 && (ship.machines.size || sim.chunks.length || ship.crewState?.crew.length)) {
    dirty = true;
    lastAnimDraw = now;
  }
  if (camTween) {
    const k = Math.min(1, (now - camTween.t0) / 400);
    const e = 1 - (1 - k) ** 3;
    const [fx, fy, fs] = camTween.from;
    const [tx, ty, ts] = camTween.to;
    cam.x = fx + (tx - fx) * e;
    cam.y = fy + (ty - fy) * e;
    cam.scale = fs + (ts - fs) * e;
    dirty = true;
    if (k >= 1) {
      camTween = null;
      updateStatus(); // the status line shows the zoom, which has changed
    }
  }
  if (dirty) {
    renderer.draw(ship, cam, overlay());
    dirty = false;
  }
  requestAnimationFrame(frame);
}

function onResize(): void {
  renderer.resize();
  dirty = true;
}
window.addEventListener('resize', onResize);
onResize();
centerShip();
refreshUi();
requestAnimationFrame(frame);

// Set the debug tools once every declaration above has run
applyDebug();

// ---------- Ship log, alerts and resource bar (SM6 phase 1) ----------
type TrendKey = 'o2' | 'co2' | 'water' | 'food' | 'ice' | 'margin';
type TrendSample = Record<TrendKey, number> & { t: number };

/** Keeps the samples of the last TREND_WINDOW_S sim seconds, plus one before them. */
function sampleTrend(rep: Report): void {
  trendHist.push({
    t: sim.time, o2: rep.o2Stored, co2: rep.co2Stored, water: rep.water, food: rep.food,
    ice: sim.ice, margin: rep.supplyMW - rep.demandMW,
  });
  while (trendHist.length > 2 && trendHist[1].t <= sim.time - TREND_WINDOW_S) trendHist.shift();
}

/** Compares the value now with the one TREND_WINDOW_S ago (the newest sample at least that old). */
function trendOf(k: TrendKey, cur: number): Trend {
  let old: TrendSample | undefined;
  for (const s of trendHist) if (s.t <= sim.time - TREND_WINDOW_S) old = s;
  old ??= trendHist[0];
  if (!old) return 'flat';
  const d = (cur - old[k]) / Math.max(1, Math.abs(old[k]));
  return d > TREND_FLAT ? 'up' : d < -TREND_FLAT ? 'down' : 'flat';
}

function daysLabel(d: number): string {
  return Number.isFinite(d) ? `${d.toFixed(1)} d` : '∞';
}

function resourceItems(rep: Report): ResItem[] {
  const margin = rep.supplyMW - rep.demandMW;
  const alive = rep.crewTotal - sim.crew.filter((c) => c.state === 'dead').length;
  return [
    {
      key: 'power', label: 'Power', value: `${fmtNum(rep.supplyMW)} / ${fmtNum(rep.demandMW)}`, small: 'MW',
      color: 'var(--res-power)', trend: trendOf('margin', margin), red: rep.supplyMW < rep.demandMW,
      title: `Power: supply ${fmtNum(rep.supplyMW)} MW, demand ${fmtNum(rep.demandMW)} MW.${fluctuation()}`, click: 'energie',
    },
    {
      key: 'o2', label: 'O₂', value: `${fmtNum(rep.o2Stored)} / ${fmtNum(rep.o2Capacity)}`, small: `${rep.avgO2.toFixed(1)} kPa`,
      color: 'var(--res-o2)', trend: trendOf('o2', rep.o2Stored), red: rep.o2Stored === 0 || rep.avgO2 < O2_TARGET_MIN,
      title: `Oxygen in the tanks: ${fmtNum(rep.o2Stored)} of ${fmtNum(rep.o2Capacity)}. Average in the ship: ${rep.avgO2.toFixed(1)} kPa.`, click: 'luft',
    },
    {
      key: 'co2', label: 'CO₂', value: `${fmtNum(rep.co2Stored)} / ${fmtNum(rep.co2Capacity)}`, small: `${rep.avgCO2.toFixed(1)} kPa`,
      color: 'var(--res-co2)', trend: trendOf('co2', rep.co2Stored), red: rep.avgCO2 > CO2_SAFE_MAX,
      title: `CO₂ in the tanks: ${fmtNum(rep.co2Stored)} of ${fmtNum(rep.co2Capacity)}. Average in the ship: ${rep.avgCO2.toFixed(1)} kPa.`, click: 'co2',
    },
    {
      key: 'water', label: 'Water', value: `${fmtNum(rep.water)} L`, small: daysLabel(rep.waterDays),
      color: 'var(--res-water)', trend: trendOf('water', rep.water), red: rep.waterDays < RUNOUT_RED_DAYS,
      title: `Water: ${fmtNum(rep.water)} L, about ${daysLabel(rep.waterDays)} left. Ice in the hangar: ${fmtNum(sim.ice)} L.`, click: 'wasser',
    },
    {
      key: 'food', label: 'Food', value: fmtNum(rep.food), small: daysLabel(rep.foodDays),
      color: 'var(--res-food)', trend: trendOf('food', rep.food), red: rep.foodDays < RUNOUT_RED_DAYS,
      title: `Food: ${fmtNum(rep.food)} units, about ${daysLabel(rep.foodDays)} left.`,
    },
    {
      key: 'ice', label: 'Ice', value: `${fmtNum(sim.ice)} L`, small: '',
      color: 'var(--res-ice)', trend: trendOf('ice', sim.ice), red: sim.ice === 0 && rep.waterDays < 5,
      title: 'Ice in the hangar. Grab chunks while they are in reach.',
    },
    {
      key: 'crew', label: 'Crew', value: `${alive} / ${rep.crewTotal}`, small: '',
      color: 'var(--res-crew)', red: alive < rep.crewTotal,
      title: `${alive} alive of ${rep.crewTotal}. Click: select the first living crew member.`, click: 'crew',
    },
  ];
}

/** Redraws the resource bar, the log, the alert cards and the room icons. Redraws only what changed. */
function renderPanels(): void {
  const rep = lastReport;
  if (!rep) return;
  roomFlagCache = roomFlags(ship, sim, rep);
  renderResourceBar($('resbar'), dayLabel(), resourceItems(rep), goalProgress());
  document.body.classList.toggle('log-open', logOpen);
  const logKey = `${sim.logRev}|${logFilter}|${logOpen}`;
  if (logKey !== logPanelKey) {
    logPanelKey = logKey;
    renderLog($('log'), sim.log, logFilter, logOpen);
  }
  const alertKey = `${alertCards.map((c) => `${c.id}:${c.count}`).join(',')}|${autopause}`;
  if (alertKey !== alertPanelKey) {
    alertPanelKey = alertKey;
    renderAlerts($('alerts'), alertCards, autopause);
  }
}

/** A danger entry that appears for the first time raises a card and, with auto-pause on, pauses the game. */
function checkAlerts(): void {
  let fresh = false;
  for (const e of sim.log) {
    if (e.sev !== 'danger' || seenDanger.has(e)) continue;
    seenDanger.add(e);
    alertCards.push(e);
    fresh = true;
  }
  if (fresh && autopause && !paused) {
    paused = true;
    lastTick = performance.now();
    reportRev = -1;
  }
}

/** A new save or a new ship: the entries already there raise no cards. */
function resetAlerts(): void {
  seenDanger = new WeakSet<LogEntry>(sim.log);
  alertCards = [];
  trendHist = [];
  logPanelKey = '';
  alertPanelKey = '';
  camTween = null;
}

/** Moves the camera (400 ms) to where an entry happened, and selects the crew member, machine or room. */
function jumpTo(e: LogEntry): void {
  const crew = e.crew !== undefined ? sim.crew.find((c) => c.id === e.crew) : undefined;
  let where: string | undefined;
  selectedCrew = null;
  selectedMachine = null;
  selectedCell = null;
  if (crew) {
    where = crew.cell;
    selectedCrew = crew.id;
  } else if (e.anchor && ship.machines.has(e.anchor)) {
    where = e.anchor;
    selectedMachine = e.anchor;
  } else if (e.cell) {
    where = e.cell;
    selectedCell = ship.roomAt(e.cell) ? e.cell : null;
  }
  if (!where) return;
  const [x, y] = centroid(...parseCell(where));
  camTween = { from: [cam.x, cam.y, cam.scale], to: [x, y, Math.max(cam.scale, 24)], t0: performance.now() };
  refreshUi();
}

const VIEW_OF_RES: Record<string, ViewMode> = { energie: 'energie', luft: 'luft', co2: 'co2', wasser: 'wasser' };
$('info').addEventListener('click', (ev) => {
  const t = ev.target as HTMLElement;
  const seal = t.closest<HTMLElement>('[data-seal]');
  if (seal) { const before = ship.toJSON(); ship.setSealed(seal.dataset.anchor!, seal.dataset.seal === '1'); commit(before); refreshUi(); return; }
  const cyc = t.closest<HTMLElement>('[data-cycle]');
  if (cyc) { cycleTo(ship, sim, cyc.dataset.cycle!, cyc.dataset.side as Side); flashMsg('Airlock cycle requested.'); refreshUi(); return; }
  const hold = t.closest<HTMLElement>('[data-hold]');
  if (hold) {
    const anchor = hold.dataset.hold!;
    setAirlockHold(sim, anchor, !(sim.airlocks[anchor]?.held ?? false));
    refreshUi();
    return;
  }
  const elec = t.closest<HTMLElement>('[data-elec]');
  if (elec) {
    const anchor = elec.dataset.anchor!;
    const before = ship.toJSON();
    const cur = ship.electroTarget.get(anchor) ?? ELECTRO_FILL_TARGET;
    const next = Math.round((cur + 0.05 * Number(elec.dataset.elec)) * 100) / 100;
    if (ship.setElectroTarget(anchor, next)) commit(before);
    return;
  }
  const b = t.closest<HTMLElement>('[data-upkeep]');
  if (!b || !ship.crewState) return;
  const err = requestUpkeep(ship, ship.crewState.jobs, b.dataset.anchor!, b.dataset.upkeep as 'maintain' | 'reseed');
  flashMsg(err ?? 'Queued for the crew.');
  refreshUi();
});

$('resbar').addEventListener('click', (ev) => {
  const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-click]');
  if (!el) return;
  const k = el.dataset.click!;
  if (k === 'crew') {
    const first = sim.crew.find((c) => c.state !== 'dead');
    if (first) { selectedCrew = first.id; refreshUi(); }
    return;
  }
  viewMode = VIEW_OF_RES[k];
  refreshUi();
});

$('log').addEventListener('click', (ev) => {
  const t = ev.target as HTMLElement;
  const f = t.closest<HTMLElement>('[data-filter]');
  if (f) {
    logFilter = f.dataset.filter as LogFilter;
    logPanelKey = '';
    renderPanels();
    return;
  }
  if (t.closest('[data-logtoggle]')) {
    logOpen = !logOpen;
    localStorage.setItem(LOGOPEN_KEY, logOpen ? '1' : '0');
    logPanelKey = '';
    renderPanels();
    return;
  }
  const row = t.closest<HTMLElement>('.row[data-id]');
  if (row) {
    const entry = sim.log.find((x) => x.id === Number(row.dataset.id));
    if (entry) jumpTo(entry);
  }
});

$('alerts').addEventListener('click', (ev) => {
  const t = ev.target as HTMLElement;
  const jump = t.closest<HTMLElement>('[data-jump]');
  if (jump) {
    const entry = sim.log.find((x) => x.id === Number(jump.dataset.jump));
    if (entry) jumpTo(entry);
    return;
  }
  const close = t.closest<HTMLElement>('[data-close]');
  if (close) {
    const id = Number(close.dataset.close);
    alertCards = alertCards.filter((c) => c.id !== id);
    renderPanels();
    return;
  }
  if (t.closest('[data-more]')) {
    logFilter = 'danger';
    logOpen = true;
    localStorage.setItem(LOGOPEN_KEY, '1');
    logPanelKey = '';
    renderPanels();
    $('log').querySelector<HTMLElement>('.list')?.scrollTo(0, 0);
  }
});
$('alerts').addEventListener('change', (ev) => {
  const cb = ev.target as HTMLInputElement;
  if (!cb.hasAttribute('data-autopause')) return;
  autopause = cb.checked;
  localStorage.setItem(AUTOPAUSE_KEY, autopause ? '1' : '0');
  cb.blur(); // so that Space keeps its meaning for the game (pause) instead of toggling the box
});

// The alert stack's height moves the info panel's top limit (see style.css)
new ResizeObserver(() => document.documentElement.style.setProperty('--alerts-h', `${$('alerts').offsetHeight + 10}px`)).observe($('alerts'));
if (lastReport) renderPanels();

// Dev only: lets the browser checks read and drive the game state (not in the built game)
if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__scale = {
    get ship() { return ship; },
    get sim() { return sim; },
    setTool(id: ToolId) { setTool(id); },
    fire(id: EventId) { fireEvent(ship, sim, id); },
    selectCell(k: string | null) { selectedCell = k; refreshUi(); },
    edgeScreen(e: string): [number, number] {
      const [p, q] = edgeWorld(e);
      const r = canvas.getBoundingClientRect();
      const m = renderer.worldToScreen(cam, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
      return [m[0] + r.left, m[1] + r.top];
    },
    screenOf(p: Pt): [number, number] {
      const r = canvas.getBoundingClientRect();
      const q = renderer.worldToScreen(cam, p);
      return [q[0] + r.left, q[1] + r.top];
    },
  };
}
