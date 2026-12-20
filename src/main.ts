// Indev 0.4: build the ship (floor, walls, doors, machines, cables, pipes), shapes for the paint tools,
// simulation with power, oxygen, water, wastewater, biomass and food, ice chunks, repairs and problem views.
// Grid: squares, each split into four triangles (see sim/grid.ts).

import { createDefaultShip, defaultShipCenter } from './sim/defaultShip';
import { cellKey, centroid, distToSegment, edgeWorld, FIELD_AREA_M2, nearestEdge, nearestLattice, parseCell, pointToCell, type Pt } from './sim/grid';
import { MACHINE_STATES, MACHINES, machineCells } from './sim/machines';
import { type MachineInst, type Room, Ship, type ShipData } from './sim/ship';
import { BRUSH_SIZES, boundaryEdges, brushCells, type BrushSize, DEFAULT_OPTS, edgesToCells, SHAPE_GROUPS, SHAPES, type ShapeKind, type ShapeOpts, type ShapeTarget, shapeTarget } from './sim/shapes';
import { breachRandom, createSim, cutRandomCable, DT, grabChunkAt, type Report, sealBreaches, type SimState, stateLabel, stepSim } from './sim/world';
import { isAlive, type CrewMember } from './sim/crew';
import { addJob, breachCell, JOB_NAMES, SKILL_NAMES, SKILLS, skillLevel, type JobKind, xpForLevel, xpToNext } from './sim/jobs';
import { capacities, efficiency, immunity, PARTS } from './sim/body';
import { type Camera, type Overlay, Renderer, type ViewMode } from './view/renderer';
import './style.css';

type ToolId =
  | 'select' | 'floor' | 'floor-remove' | 'wall' | 'wall-remove' | 'door' | 'door-remove'
  | 'machine' | 'machine-remove' | 'relocate' | 'cable' | 'pipe' | 'cut' | 'repair' | 'grab';
interface Tool { id: ToolId; name: string; key: string; color: string; hint: string }

const TOOLS: Tool[] = [
  { id: 'select', name: 'Select', key: '1', color: '#4fd1ff', hint: 'Click a room to show its data.' },
  { id: 'floor', name: 'Place floor', key: '2', color: '#5fe08a', hint: 'Paint floor with the shape below. Shift removes. The hull forms automatically.' },
  { id: 'floor-remove', name: 'Remove floor', key: '3', color: '#ff5d5d', hint: 'Removes floor with the shape below, together with walls, doors, machines, cables and pipes on it.' },
  { id: 'wall', name: 'Draw wall', key: '4', color: '#a0dcff', hint: 'Walls on edges between two floor cells. Lines or outlines of the shape below. Shift removes.' },
  { id: 'wall-remove', name: 'Remove wall', key: '5', color: '#ff8a6d', hint: 'Removes walls and doors on the edges of the shape below.' },
  { id: 'door', name: 'Place door', key: '6', color: '#e0b13a', hint: 'Click an interior edge to place a door (replaces the wall).' },
  { id: 'door-remove', name: 'Remove door', key: '7', color: '#ff8a6d', hint: 'Click a door to remove it. An open edge remains.' },
  { id: 'machine', name: 'Place machine', key: '8', color: '#ffb86b', hint: 'Click to queue the machine selected below: the crew builds it. Green = fits, red = not possible.' },
  { id: 'machine-remove', name: 'Remove machine', key: '9', color: '#ff8a6d', hint: 'Click to remove the machine under the pointer (or a planned build on that square).' },
  { id: 'relocate', name: 'Relocate machine', key: 'm', color: '#c08bff', hint: 'Click a machine, then a free square. A crew member takes it apart, carries it and sets it up there.' },
  { id: 'cable', name: 'Lay cable', key: 'k', color: '#ffd24d', hint: 'Cables carry power. A cut cable carries nothing. Shift removes.' },
  { id: 'pipe', name: 'Lay pipe', key: 'l', color: '#7fe6ff', hint: 'Pipes carry oxygen from the algae tanks to the oxygen outlets. Shift removes.' },
  { id: 'cut', name: 'Cut cable', key: 'j', color: '#ff3b3b', hint: 'Cuts the cables under the shape below, to test the grid. Shift repairs.' },
  { id: 'repair', name: 'Repair', key: 'h', color: '#9fe0ff', hint: 'Click a breach in the hull or paint over cut cables to queue repairs. The crew does the work.' },
  { id: 'grab', name: 'Grab ice', key: 'g', color: '#bfe9ff', hint: 'Click an ice chunk within reach to take its ice into the hangar.' },
];
/** Tools that paint triangles (floor, cables, pipes, cut, repair) and tools that paint walls */
const CELL_TOOLS: ToolId[] = ['floor', 'floor-remove', 'cable', 'pipe', 'cut', 'repair'];
const WALL_TOOLS: ToolId[] = ['wall', 'wall-remove'];
const VIEWS: { id: ViewMode; name: string }[] = [
  { id: 'normal', name: 'Normal' },
  { id: 'energie', name: 'Power' },
  { id: 'luft', name: 'Air' },
  { id: 'wasser', name: 'Water' },
  { id: 'probleme', name: 'Problems' },
];
const SPEEDS = [1, 4, 10];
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
let lastReport: Report | null = null;
let paused = true;
let speedIdx = 0;
let simAcc = 0;
let lastTick = performance.now();
let lastInfo = 0;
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
let spaceDown = false;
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

const canvas = document.getElementById('view') as HTMLCanvasElement;
const renderer = new Renderer(canvas);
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
  return stepSim(ship, {
    ...sim,
    air: { ...sim.air },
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
function togglePause(): void {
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
      case 'floor': ship.setFloor(k, !remove); break;
      case 'floor-remove': ship.setFloor(k, false); break;
      case 'cable': ship.setCable(k, !remove); break;
      case 'pipe': ship.setPipe(k, !remove); break;
      case 'cut': ship.setCableBroken(k, !remove); break;
      case 'repair': queueRepair(k); break;
      default: break;
    }
  }
}
/** Walls on edges. Removing also removes doors. */
function applyWalls(edges: string[], remove: boolean): void {
  for (const e of edges) {
    if (!remove) ship.setWall(e, true);
    else { ship.setWall(e, false); ship.setDoor(e, false); }
  }
}
/** Lines and areas: walls use the edges (or the outline of an area), other tools use the triangles. */
function applyTarget(t: ToolId, target: ShapeTarget, remove: boolean): void {
  if (WALL_TOOLS.includes(t)) applyWalls(target.edges ?? boundaryEdges(target.cells ?? []), remove);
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
    const problem = ship.machineProblem(cell, machineId);
    if (problem) { flashMsg(problem); return; }
    if (roster) {
      // Building is a job: the crew places the machine when the work is done
      if (roster.jobs.some((j) => j.kind === 'build' && j.cell === cell)) { flashMsg('A build is already planned here.'); return; }
      addJob(roster.jobs, { kind: 'build', cell, to: null, machine: machineId, facing: 0 });
      flashMsg(roster.crew.some(isAlive) ? 'Build queued for the crew.' : 'Build queued: nobody on board to build it yet.');
      commit(before);
      return;
    }
    ship.placeMachine(cell, machineId);
  } else if (!ship.removeMachineAt(cell)) {
    const i = roster ? roster.jobs.findIndex((j) => j.kind === 'build' && j.cell === cell && j.assignee === null) : -1;
    if (roster && i >= 0) {
      roster.jobs.splice(i, 1);
      flashMsg('Planned build removed.');
      commit(before);
      return;
    }
    flashMsg('There is no machine here.');
    return;
  }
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

/** Relocate tool: first click picks the machine, second click the target square (a relocate job). */
let relocateFrom: string | null = null;
function relocateAction(p: Pt): void {
  const cell = cellAt(p);
  if (relocateFrom === null) {
    const m = ship.machineAt(cell);
    if (!m) { flashMsg('Click a machine to relocate it.'); return; }
    relocateFrom = m.anchor;
    flashMsg(`${MACHINES[m.type]?.name ?? m.type}: now click the new square.`);
    return;
  }
  const from = relocateFrom;
  const m = ship.machineAt(from);
  if (!m) { relocateFrom = null; flashMsg('The machine is gone.'); return; }
  if (!ship.floor.has(cell)) { relocateFrom = null; flashMsg('Relocation cancelled.'); return; }
  const problem = ship.machineProblem(cell, m.type);
  if (problem) { flashMsg(problem); return; }
  const roster = ship.crewState;
  if (!roster) { relocateFrom = null; flashMsg('No crew on this ship to move machines.'); return; }
  const before = ship.toJSON();
  addJob(roster.jobs, { kind: 'relocate', cell: from, to: cell, machine: m.type, facing: ship.facing.get(from) ?? 0, from });
  relocateFrom = null;
  flashMsg(roster.crew.some(isAlive) ? 'Relocation queued for the crew.' : 'Relocation queued: nobody on board yet.');
  commit(before);
}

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
  const open = (ship.crewState?.jobs ?? []).map((j) => {
    const who = j.assignee === null ? '' : (ship.crewState?.crew.find((x) => x.id === j.assignee)?.name ?? '');
    const where = j.to ? `${j.cell} → ${j.to}` : j.cell;
    const cancel = j.assignee === null ? ` <button data-cancel="${j.id}">Cancel</button>` : '';
    return `<tr><td>${JOB_NAMES[j.kind]}</td><td>${where}</td><td>${who || 'waiting'}${cancel}</td></tr>`;
  }).join('');
  return `<table class="crew">${prio}</table>
    <div class="sub">Skills</div><table class="crew"><tr><td><b>Skill</b></td><td><b>Level</b></td><td><b>To next</b></td></tr>${skills}</table>
    <div class="sub">Open jobs</div>${open ? `<table class="crew">${open}</table>` : '<div class="sub">None.</div>'}`;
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
  if (e.button === 1 || e.button === 2 || (e.button === 0 && spaceDown)) {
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
      refreshUi();
      return;
    }
    const room = roomAtPoint(p);
    selectedCell = room ? cellAt(p) : null;
    selectedCrew = null;
    refreshUi();
    return;
  }
  if (tool === 'relocate') { relocateAction(p); return; }
  if (tool === 'machine' || tool === 'machine-remove') {
    machineAction(p);
    dirty = true;
    return;
  }
  if (tool === 'grab') {
    const id = nearestChunk(p);
    if (id === null) { flashMsg('No ice chunk within reach here.'); return; }
    const liters = grabChunkAt(sim, p);
    flashMsg(`+${liters} L ice in the hangar.`);
    afterSimChange();
    return;
  }
  if (tool === 'repair') {
    const edge = nearestBreach(p);
    if (edge) { queueBreachRepair(edge); return; }
  }
  const remove = tool === 'floor-remove' || tool === 'wall-remove' || tool === 'repair' || e.shiftKey;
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
  if (tool === 'door') ship.setDoor(nearestEdge(p[0], p[1]), true);
  else if (tool === 'door-remove') ship.setDoor(nearestEdge(p[0], p[1]), false);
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
    applyWalls([...st.edges], st.remove);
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

window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'SELECT') return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (mod) return;
  if (e.key === ' ') { spaceDown = true; e.preventDefault(); return; }
  const t = TOOLS.find((x) => x.key === e.key);
  if (t) { setTool(t.id); return; }
  const key = e.key.toLowerCase();
  if (key === 'b') { setTool('floor'); shape = 'rect'; refreshUi(); return; }
  if (key === 'r') rotateHovered();
  else if (key === 'e') cycleHovered();
  else if (key === 'v') cycleView();
  else if (key === 'p') togglePause();
  else if (key === 't') cycleSpeed();
  else if (key === 'x') breakHull();
  else if (key === 'c') sealHull();
  else if (key === 'y') cutCable();
  else if (e.key === '[') setBrush(BRUSH_SIZES.findIndex((b) => b.id === brushSize) - 1);
  else if (e.key === ']') setBrush(BRUSH_SIZES.findIndex((b) => b.id === brushSize) + 1);
  else if (key === 'f') centerShip();
  else if (e.key === '?') toggleHelp();
  else if (e.key === 'Escape') { stroke = null; selectedCell = null; selectedCrew = null; $('help').hidden = true; refreshUi(); }
});
window.addEventListener('keyup', (e) => { if (e.key === ' ') spaceDown = false; });

function breakHull(): void {
  const e = breachRandom(ship, sim);
  flashMsg(e ? 'Breach in the hull: air is escaping. Repair it with the repair tool (H).' : 'No hull to breach.');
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
function cycleSpeed(): void {
  speedIdx = (speedIdx + 1) % SPEEDS.length;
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
  relocateFrom = null;
  tool = id;
  stroke = null;
  refreshUi();
}
function setBrush(i: number): void {
  brushSize = BRUSH_SIZES[Math.max(0, Math.min(BRUSH_SIZES.length - 1, i))].id;
  refreshUi();
}
function toggleHelp(): void { $('help').hidden = !$('help').hidden; }

$('tool-list').innerHTML = TOOLS.map((t) => `<button data-tool="${t.id}"><span class="sw" style="background:${t.color}"></span>${t.name}<kbd>${t.key}</kbd></button>`).join('');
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
$('new').onclick = () => { if (ship.floor.size === 0 || confirm('Start with an empty ship? (Undo is possible.)')) replaceShip(new Ship()); };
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
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tab],[data-close],[data-cancel]');
  if (!el) return;
  if (el.dataset.close !== undefined) { selectedCrew = null; refreshUi(); return; }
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
$('sim-btn').onclick = togglePause;
$('speed-btn').onclick = cycleSpeed;
$('view-btn').onclick = cycleView;
$('breach-btn').onclick = breakHull;
$('seal-btn').onclick = sealHull;
$('cut-btn').onclick = cutCable;
$('help-btn').onclick = toggleHelp;
$('help-close').onclick = toggleHelp;

// The side panels start below the top bar, whatever its height (it wraps on narrow windows)
const topbar = $('topbar');
const placePanels = (): void => {
  document.documentElement.style.setProperty('--top', `${topbar.offsetHeight + 16}px`);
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
  $('sim-btn').textContent = paused ? '▶ Start' : '❚❚ Pause';
  $('speed-btn').textContent = `${SPEEDS[speedIdx]}×`;
  $('view-btn').textContent = `View: ${VIEWS.find((v) => v.id === viewMode)!.name}`;
  renderInfo();
  updateStatus();
  dirty = true;
}

const STATE_NAMES: Record<string, string> = { awake: 'awake', asleep: 'asleep', unconscious: 'unconscious' };
const CONDITION_NAMES: Record<string, string> = {
  malnourished: 'malnourished', dehydrated: 'dehydrated', hypoxia: 'hypoxia', sleepDeprived: 'sleep deprived',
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
      <tr><td>Air avg</td><td>${r.avgAir.toFixed(0)} %</td></tr>
      <tr><td>Water</td><td>${r.water.toFixed(0)} L · ${days(r.waterDays)}</td></tr>
      <tr><td>Wastewater</td><td>${r.wastewater.toFixed(0)} L</td></tr>
      <tr><td>Ice in hangar</td><td>${r.ice.toFixed(0)} L</td></tr>
      <tr><td>Biomass</td><td>${r.biomass.toFixed(0)}</td></tr>
      <tr><td>Food</td><td>${r.food.toFixed(0)} · ${days(r.foodDays)}</td></tr>
      <tr><td>Ice chunks in reach</td><td>${r.chunks}</td></tr>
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

const partName = (id: string): string => {
  const s = id.replace(/_l$/, ' (left)').replace(/_r$/, ' (right)').replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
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
  if (a.kind === 'treat') return 'being treated in the sickbay';
  if (a.kind === 'job') {
    const j = ship.crewState?.jobs.find((x) => x.id === a.jobId);
    if (!j) return 'job';
    return `${JOB_NAMES[j.kind]}, ${j.stage === 0 ? 'first' : 'second'} stage`;
  }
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
    const capRows = caps.map(([n, v]) => `<tr><td>${n}</td><td>${pct(v)}</td></tr>`).join('');
    const partRows = PARTS.map((p) => {
      const e = efficiency(c.body, p.id);
      const cls = e === 0 ? 'lost' : e < 1 ? 'hurt' : '';
      return `<tr class="${cls}"><td>${partName(p.id)}${p.vital ? ' ♥' : ''}</td><td>${pct(e)}</td></tr>`;
    }).join('');
    return `<table>${capRows}</table><h3>Body parts</h3><table>${partRows}</table>
      <p>♥ = vital part: losing it is death.</p>`;
  }
  const bar = (label: string, v: number) =>
    `<div class="bar"><span>${label}</span><div class="track"><i style="width:${Math.round(v * 100)}%"></i></div><b>${pct(v)}</b></div>`;
  const conds = c.conditions.length
    ? c.conditions.map((x) => `<tr><td>${CONDITION_NAMES[x.id] ?? x.id}</td><td>${pct(x.severity)}</td></tr>`).join('')
    : '<tr><td colspan="2">none</td></tr>';
  const room = ship.roomAt(c.cell)?.type ?? '—';
  return `${bar('Food', c.food)}${bar('Water', c.water)}${bar('Rest', c.rest)}
    <h3>Now</h3>
    <table>
      <tr><td>Doing</td><td>${describeAction(c)}</td></tr>
      <tr><td>Room</td><td>${room}</td></tr>
      <tr><td>Bunk</td><td>${c.bunk ? 'yes' : 'none'}</td></tr>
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

function renderInfo(): void {
  renderCrewPanel();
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
      return `<tr><td>${MACHINES[m.type].name}</td><td>${stateLabel(m.state)}${power}</td></tr>${iss ? `<tr><td colspan="2" class="warn">⚠ ${iss.text}</td></tr>` : ''}`;
    }).join('');
    html += `<h3>Room ${idx}</h3>
      <div class="name">${sel.type}</div>
      <table>
        <tr><td>Floor triangles</td><td>${sel.cells.length}</td></tr>
        <tr><td>Area</td><td>${(sel.cells.length * FIELD_AREA_M2).toFixed(0)} m²</td></tr>
        <tr><td>Doors</td><td>${sel.doors.length}</td></tr>
        ${machineRows || '<tr><td>Machines</td><td>none</td></tr>'}
      </table>`;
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
    <tr><td>Pipe triangles</td><td>${ship.pipes.size}</td></tr>
    <tr><td>Wall edges</td><td>${ship.walls.size}</td></tr>
    <tr><td>Doors</td><td>${ship.doors.size}</td></tr>
    <tr><td>Hull edges</td><td>${ship.hullEdges().length}</td></tr>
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
      if (iss) extra = ` · <span style="color:#ffb86b">${iss.text}</span>`;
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
function overlay(): Overlay {
  const ov: Overlay = {
    brushCells: [], brushMode: 'add', edgePreview: [], edgeMode: 'wall', latticeMarker: null,
    hoverRoom: null, selectedRoom: null, machinePreview: null,
    mode: viewMode,
    powered: lastReport?.powered ?? NO_SET,
    unpowered: lastReport?.unpowered ?? NO_SET,
    air: (c) => sim.air[c] ?? 100,
    issues: lastReport?.issues ?? new Map(),
    breaches: sim.breaches,
    chunks: sim.chunks,
    crew: sim.crew.filter(isAlive).map((c) => ({ id: c.id, cell: c.cell, state: c.state })),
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

  if (tool === 'select') {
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
  const elapsed = Math.min(0.25, (now - lastTick) / 1000);
  lastTick = now;
  if (!paused) {
    simAcc += elapsed * SPEEDS[speedIdx];
    let steps = 0;
    while (simAcc >= DT && steps < 500) {
      lastReport = stepSim(ship, sim, DT);
      simAcc -= DT;
      steps++;
    }
    if (steps >= 500) simAcc = 0;
    if (steps) {
      dirty = true;
      if (now - lastInfo > 400) { lastInfo = now; renderInfo(); updateStatus(); }
    }
  } else if (ship.revision !== reportRev) {
    reportRev = ship.revision;
    lastReport = previewReport();
    dirty = true;
  }
  if (ship.revision !== lastRev) {
    lastRev = ship.revision;
    renderInfo();
    dirty = true;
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
