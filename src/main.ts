// Indev 0.3: build the ship (floor, walls, doors, machines, cables, pipes), rotate and switch machines,
// simulation with power, oxygen, water and food, power and air views.
// Grid: squares, each split into four triangles (floor cells). See sim/grid.ts.

import { createDefaultShip, defaultShipCenter } from './sim/defaultShip';
import { cellKey, centroid, edgeWorld, FIELD_AREA_M2, type Lattice, nearestEdge, nearestLattice, parseCell, pointToCell, type Pt, straightLine } from './sim/grid';
import { MACHINE_STATES, MACHINES, machineCells } from './sim/machines';
import { type MachineInst, type Room, Ship, type ShipData } from './sim/ship';
import { breachRandom, createSim, DT, type Report, sealBreaches, type SimState, stateLabel, stepSim } from './sim/world';
import { type Camera, type Overlay, Renderer, type ViewMode } from './view/renderer';
import './style.css';

type ToolId = 'select' | 'floor' | 'floor-remove' | 'area' | 'wall' | 'wall-remove' | 'door' | 'door-remove' | 'machine' | 'machine-remove' | 'cable' | 'pipe';
interface Tool { id: ToolId; name: string; key: string; color: string; hint: string }

const TOOLS: Tool[] = [
  { id: 'select', name: 'Select', key: '1', color: '#4fd1ff', hint: 'Click a room to show its data.' },
  { id: 'floor', name: 'Place floor', key: '2', color: '#5fe08a', hint: 'Drag to paint floor triangles. The hull forms automatically.' },
  { id: 'floor-remove', name: 'Remove floor', key: '3', color: '#ff5d5d', hint: 'Drag to remove floor triangles together with the walls, doors, machines, cables and pipes on them.' },
  { id: 'wall', name: 'Draw wall', key: '4', color: '#a0dcff', hint: 'Start at a lattice point and drag: straight wall at 0°, 45°, 90° or 135°. Click = one edge.' },
  { id: 'wall-remove', name: 'Remove wall', key: '5', color: '#ff8a6d', hint: 'Like Draw wall, but removes walls and doors along the line.' },
  { id: 'door', name: 'Place door', key: '6', color: '#e0b13a', hint: 'Click an interior edge to place a door (replaces the wall).' },
  { id: 'door-remove', name: 'Remove door', key: '7', color: '#ff8a6d', hint: 'Click a door to remove it. An open edge remains.' },
  { id: 'area', name: 'Fill area', key: 'b', color: '#5fe08a', hint: 'Drag to fill a rectangle with floor. Shift+drag removes it.' },
  { id: 'machine', name: 'Place machine', key: '8', color: '#ffb86b', hint: 'Click to place the machine selected below. Green = fits, red = not possible.' },
  { id: 'machine-remove', name: 'Remove machine', key: '9', color: '#ff8a6d', hint: 'Click to remove the machine under the pointer.' },
  { id: 'cable', name: 'Lay cable', key: 'k', color: '#ffd24d', hint: 'Paints cables on floor triangles. Power only flows through cables. Shift removes.' },
  { id: 'pipe', name: 'Lay pipe', key: 'l', color: '#7fe6ff', hint: 'Paints pipes that carry oxygen from the algae tanks. Shift removes.' },
];
/** Brush radius in squares */
const BRUSHES = [{ label: '1', r: 0 }, { label: 'S', r: 1 }, { label: 'M', r: 2.2 }, { label: 'L', r: 4 }];
const SPEEDS = [1, 4, 10];
const VIEWS: { id: ViewMode; name: string }[] = [{ id: 'normal', name: 'Normal' }, { id: 'energie', name: 'Power' }, { id: 'luft', name: 'Air' }];
const STORAGE_KEY = 'raumschiff-dreieck:schiff';
const NO_SET = new Set<string>();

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
let brush = 1;
let layerRemove = false;
let machineId = 'koje';
const [cx0, cy0] = defaultShipCenter();
const cam: Camera = { x: cx0, y: cy0, scale: 12 };
const undoStack: ShipData[] = [];
const redoStack: ShipData[] = [];
let selectedCell: string | null = null;
let mouse: Pt | null = null; // world coordinates
let spaceDown = false;
let pan: { sx: number; sy: number; cx: number; cy: number } | null = null;
let stroke: { before: ShipData; rev: number; last: Pt; area?: { start: Pt; end: Pt; remove: boolean } } | null = null;
let line: { start: Lattice; edges: string[] } | null = null;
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
  ship = Ship.fromJSON(prev);
  store();
  refreshUi();
}
function redo(): void {
  const next = redoStack.pop();
  if (!next) return;
  undoStack.push(ship.toJSON());
  ship = Ship.fromJSON(next);
  store();
  refreshUi();
}

// ---------- Simulation ----------
/** Report for the current state without fast-forwarding the simulation (only when paused). */
function previewReport(): Report {
  return stepSim(ship, { ...sim, air: { ...sim.air }, charge: { ...sim.charge }, breaches: [...sim.breaches] }, DT);
}
function togglePause(): void {
  paused = !paused;
  lastTick = performance.now();
  reportRev = -1;
  refreshUi();
}

// ---------- Tools ----------
const isLineTool = () => tool === 'wall' || tool === 'wall-remove';
const isBrushTool = () => tool === 'floor' || tool === 'floor-remove';
const isLayerTool = () => tool === 'cable' || tool === 'pipe';

/** Triangle (cell key) under a world point. */
function cellAt(p: Pt): string {
  return cellKey(...pointToCell(p[0], p[1]));
}

function brushCells(p: Pt): string[] {
  const radius = BRUSHES[brush].r;
  const [i0, j0] = pointToCell(p[0], p[1]);
  if (radius === 0) return [cellAt(p)];
  const out: string[] = [];
  const R = Math.ceil(radius) + 1;
  for (let j = j0 - R; j <= j0 + R; j++) {
    for (let i = i0 - R; i <= i0 + R; i++) {
      for (let d = 0; d < 4; d++) {
        const [x, y] = centroid(i, j, d);
        if (Math.hypot(x - p[0], y - p[1]) <= radius) out.push(cellKey(i, j, d));
      }
    }
  }
  return out;
}
function paintAt(p: Pt): void {
  if (isLayerTool()) {
    for (const k of brushCells(p)) {
      if (!ship.floor.has(k)) continue;
      if (tool === 'cable') ship.setCable(k, !layerRemove);
      else ship.setPipe(k, !layerRemove);
    }
    return;
  }
  const on = tool === 'floor';
  for (const k of brushCells(p)) ship.setFloor(k, on);
}
function paintAlong(a: Pt, b: Pt): void {
  const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.25));
  for (let i = 1; i <= steps; i++) paintAt([a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps]);
}
function applyEdges(edges: string[]): void {
  for (const e of edges) {
    if (tool === 'wall') ship.setWall(e, true);
    else { ship.setWall(e, false); ship.setDoor(e, false); }
  }
}
function fillArea(a: { start: Pt; end: Pt; remove: boolean }): void {
  const x0 = Math.min(a.start[0], a.end[0]), x1 = Math.max(a.start[0], a.end[0]);
  const y0 = Math.min(a.start[1], a.end[1]), y1 = Math.max(a.start[1], a.end[1]);
  for (let j = Math.floor(y0) - 1; j <= Math.ceil(y1) + 1; j++) {
    for (let i = Math.floor(x0) - 1; i <= Math.ceil(x1) + 1; i++) {
      for (let d = 0; d < 4; d++) {
        const [x, y] = centroid(i, j, d);
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) ship.setFloor(cellKey(i, j, d), !a.remove);
      }
    }
  }
}
function machineAction(p: Pt): void {
  const cell = cellAt(p);
  const before = ship.toJSON();
  if (tool === 'machine') {
    const problem = ship.machineProblem(cell, machineId);
    if (problem) { flashMsg(problem); return; }
    ship.placeMachine(cell, machineId);
  } else if (!ship.removeMachineAt(cell)) {
    flashMsg('There is no machine here.');
    return;
  }
  commit(before);
}
function flashMsg(text: string): void {
  flash = { text, until: Date.now() + 2500 };
  updateStatus();
}

function roomAtPoint(p: Pt | null): Room | null {
  if (!p) return null;
  return ship.roomAt(cellAt(p)) ?? null;
}
function hoveredMachine(): MachineInst | undefined {
  if (!mouse) return undefined;
  return ship.machineAt(cellAt(mouse));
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
    const room = roomAtPoint(p);
    selectedCell = room ? cellAt(p) : null;
    refreshUi();
    return;
  }
  if (tool === 'machine' || tool === 'machine-remove') {
    machineAction(p);
    dirty = true;
    return;
  }
  if (isLayerTool()) layerRemove = e.shiftKey;
  stroke = {
    before: ship.toJSON(),
    rev: ship.revision,
    last: p,
    area: tool === 'area' ? { start: p, end: p, remove: e.shiftKey } : undefined,
  };
  if (isBrushTool() || isLayerTool()) paintAt(p);
  else if (isLineTool()) line = { start: nearestLattice(p[0], p[1]), edges: [] };
  else if (tool === 'door') ship.setDoor(nearestEdge(p[0], p[1]), true);
  else if (tool === 'door-remove') ship.setDoor(nearestEdge(p[0], p[1]), false);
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
  if (stroke?.area) stroke.area.end = p;
  if (stroke && (isBrushTool() || isLayerTool())) { paintAlong(stroke.last, p); stroke.last = p; }
  if (line) line.edges = straightLine(line.start, p[0], p[1]).edges;
  dirty = true;
  updateStatus();
});
function endPointer(e: PointerEvent): void {
  if (pan) { pan = null; canvas.classList.remove('pan'); return; }
  if (!stroke) return;
  if (stroke.area) fillArea(stroke.area);
  if (line) {
    const p = worldFromEvent(e);
    applyEdges(line.edges.length ? line.edges : [nearestEdge(p[0], p[1])]);
    line = null;
  }
  if (ship.revision !== stroke.rev) commit(stroke.before);
  stroke = null;
  dirty = true;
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
  if (key === 'r') rotateHovered();
  else if (key === 'e') cycleHovered();
  else if (key === 'v') cycleView();
  else if (key === 'p') togglePause();
  else if (key === 't') cycleSpeed();
  else if (key === 'x') breakHull();
  else if (key === 'c') sealHull();
  else if (e.key === '[') setBrush(brush - 1);
  else if (e.key === ']') setBrush(brush + 1);
  else if (key === 'f') centerShip();
  else if (e.key === '?') toggleHelp();
  else if (e.key === 'Escape') { line = null; selectedCell = null; $('help').hidden = true; refreshUi(); }
});
window.addEventListener('keyup', (e) => { if (e.key === ' ') spaceDown = false; });

function breakHull(): void {
  const e = breachRandom(ship, sim);
  if (paused) lastReport = previewReport();
  flashMsg(e ? 'Breach in the hull: air is escaping.' : 'No hull to breach.');
  dirty = true;
}
function sealHull(): void {
  sealBreaches(sim);
  if (paused) lastReport = previewReport();
  flashMsg('Breaches sealed.');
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
  cam.scale = Math.max(3, Math.min(60, Math.min((renderer.w - 40) / (maxX - minX + 4), (renderer.h - 160) / (maxY - minY + 4))));
  dirty = true;
}

// ---------- Interface ----------
function setTool(id: ToolId): void { tool = id; line = null; refreshUi(); }
function setBrush(i: number): void { brush = Math.max(0, Math.min(BRUSHES.length - 1, i)); refreshUi(); }
function toggleHelp(): void { $('help').hidden = !$('help').hidden; }

$('tool-list').innerHTML = TOOLS.map((t) => `<button data-tool="${t.id}"><span class="sw" style="background:${t.color}"></span>${t.name}<kbd>${t.key}</kbd></button>`).join('');
$('brush-list').innerHTML = BRUSHES.map((b, i) => `<button data-brush="${i}">${b.label}</button>`).join('');
document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool as ToolId)));
document.querySelectorAll<HTMLButtonElement>('[data-brush]').forEach((b) => (b.onclick = () => setBrush(Number(b.dataset.brush))));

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
$('sim-btn').onclick = togglePause;
$('speed-btn').onclick = cycleSpeed;
$('view-btn').onclick = cycleView;
$('breach-btn').onclick = breakHull;
$('seal-btn').onclick = sealHull;
$('help-btn').onclick = toggleHelp;
$('help-close').onclick = toggleHelp;

function refreshUi(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
  document.querySelectorAll<HTMLButtonElement>('[data-brush]').forEach((b) => {
    b.classList.toggle('on', Number(b.dataset.brush) === brush);
    b.disabled = !(isBrushTool() || isLayerTool());
  });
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

function simHtml(): string {
  const r = lastReport;
  if (!r) return '';
  const days = (d: number) => (Number.isFinite(d) ? `${d.toFixed(0)} days` : 'unlimited');
  const shown = r.warnings.slice(0, 6).map((w) => `<div class="warn">⚠ ${w}</div>`).join('');
  const more = r.warnings.length > 6 ? `<div class="warn">… ${r.warnings.length - 6} more</div>` : '';
  return `<hr style="border:0;border-top:1px solid var(--line);margin:12px 0">
    <h3>Simulation · Day ${r.day}</h3>
    <table>
      <tr><td>Power</td><td>${r.supplyMW.toFixed(0)} / ${r.demandMW.toFixed(0)} MW</td></tr>
      <tr><td>Air avg</td><td>${r.avgAir.toFixed(0)} %</td></tr>
      <tr><td>Water</td><td>${r.water.toFixed(0)} L · ${days(r.waterDays)}</td></tr>
      <tr><td>Ice</td><td>${r.ice.toFixed(0)} L</td></tr>
      <tr><td>Food</td><td>${r.food.toFixed(0)} · ${days(r.foodDays)}</td></tr>
    </table>${shown}${more}`;
}

function renderInfo(): void {
  const rooms = ship.rooms();
  const sel = selectedCell ? ship.roomAt(selectedCell) : undefined;
  const noDoor = rooms.filter((r) => r.doors.length === 0);
  let html = '';
  if (sel) {
    const idx = rooms.indexOf(sel) + 1;
    const machineRows = sel.machines.map((a) => {
      const m = ship.machineAt(a)!;
      const power = m.state !== 'aus' && !(lastReport?.powered.has(a)) ? ' · no power' : '';
      return `<tr><td>${MACHINES[m.type].name}</td><td>${stateLabel(m.state)}${power}</td></tr>`;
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
    html += '<hr style="border:0;border-top:1px solid var(--line);margin:12px 0">';
  }
  html += `<h3>Ship</h3><table>
    <tr><td>Floor triangles</td><td>${ship.floor.size}</td></tr>
    <tr><td>Area</td><td>${(ship.floor.size * FIELD_AREA_M2).toFixed(0)} m²</td></tr>
    <tr><td>Rooms</td><td>${rooms.length}</td></tr>
    <tr><td>Machines</td><td>${ship.machines.size}</td></tr>
    <tr><td>Cable triangles</td><td>${ship.cables.size}</td></tr>
    <tr><td>Pipe triangles</td><td>${ship.pipes.size}</td></tr>
    <tr><td>Wall edges</td><td>${ship.walls.size}</td></tr>
    <tr><td>Doors</td><td>${ship.doors.size}</td></tr>
    <tr><td>Hull edges</td><td>${ship.hullEdges().length}</td></tr></table>`;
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
    if (m) pos += ` · ${MACHINES[m.type].name}: ${stateLabel(m.state)}, facing ${m.facing * 45}°`;
    if (tool === 'machine') {
      const problem = ship.machineProblem(cellKey(i, j, d), machineId);
      extra = problem ? ` · <span style="color:#ff8a6d">${problem}</span>` : ' · <span style="color:#7fe0a0">fits</span>';
    }
  }
  if (flash && Date.now() < flash.until) extra = ` · <span style="color:#ffb86b">${flash.text}</span>`;
  const lineInfo = line && line.edges.length ? ` · Line <b>${line.edges.length}</b> edges (${lengthMeters(line.edges).toFixed(1)} m)` : '';
  $('status').innerHTML = `<b>${t.name}</b> – ${t.hint}${pos}${extra}${lineInfo} · Zoom ${cam.scale.toFixed(0)}`;
}

// ---------- Drawing ----------
const emptyPowered = NO_SET;
function overlay(): Overlay {
  const ov: Overlay = {
    brushCells: [], brushMode: 'add', edgePreview: [], edgeMode: 'wall', latticeMarker: null,
    hoverRoom: null, selectedRoom: null, machinePreview: null, area: null, areaRemove: false,
    mode: viewMode,
    powered: lastReport?.powered ?? emptyPowered,
    unpowered: lastReport?.unpowered ?? emptyPowered,
    air: (c) => sim.air[c] ?? 100,
  };
  if (selectedCell) ov.selectedRoom = ship.roomAt(selectedCell) ?? null;
  if (stroke?.area) {
    ov.area = [stroke.area.start, stroke.area.end];
    ov.areaRemove = stroke.area.remove;
  }
  if (!mouse || pan) return ov;
  if (tool === 'select') {
    ov.hoverRoom = roomAtPoint(mouse);
  } else if (tool === 'machine') {
    const anchor = cellAt(mouse);
    ov.machinePreview = { cells: machineCells(machineId, anchor), ok: ship.machineProblem(anchor, machineId) === null };
  } else if (isBrushTool() || isLayerTool()) {
    ov.brushCells = brushCells(mouse);
    ov.brushMode = tool === 'floor-remove' ? 'remove' : 'add';
  } else if (isLineTool()) {
    ov.edgeMode = tool === 'wall' ? 'wall' : 'remove';
    if (line) {
      ov.edgePreview = line.edges;
      ov.latticeMarker = line.start;
    } else {
      ov.latticeMarker = nearestLattice(mouse[0], mouse[1]);
      ov.edgePreview = [nearestEdge(mouse[0], mouse[1])];
    }
  } else if (tool === 'door' || tool === 'door-remove') {
    ov.edgeMode = tool === 'door' ? 'door' : 'remove';
    ov.edgePreview = [nearestEdge(mouse[0], mouse[1])];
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
