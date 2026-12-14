import { Camera } from './render/camera';
import { Effects } from './render/fx';
import { type ResidentMark, drawMap } from './render/mapView';
import { mapPosition } from './render/positions';
import { generateWorld } from './sim/cityGen';
import { castSpell, chooseSide } from './sim/commands';
import { spellById } from './sim/spells';
import { step } from './sim/tick';
import type { Side, World } from './sim/world';
import { FollowCard } from './ui/followCard';
import { Hud, SIDE_LABEL, type Speed } from './ui/hud';
import { SectionPanel } from './ui/sectionPanel';
import { SidePicker } from './ui/sidePicker';
import { SpellBar } from './ui/spellBar';
import { Toasts } from './ui/toast';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const ctx = canvas.getContext('2d')!;
const hint = document.querySelector<HTMLDivElement>('#hint')!;
const targetHint = document.querySelector<HTMLDivElement>('#targethint')!;
const topbar = document.querySelector<HTMLDivElement>('#topbar')!;

const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || Math.floor(Math.random() * 1e6);
let world: World = generateWorld(seed);
const cam = new Camera();
const fx = new Effects();

/** Simulation speed: ticks (game minutes) per real second; 0 is paused. */
let speed: Speed = 0;
/** Fraction of the next tick already elapsed (for smooth drawing). */
let tickProgress = 0;

/** Who we follow, and whether the camera tracks them. */
let followId: string | null = null;
let cameraLocked = false;
/** Whether the open section panel was opened by following someone into a building. */
let sectionFromFollow = false;
let marks: ResidentMark[] = [];

/** A spell waiting for its targets. */
let targeting: { spellId: string; picked: string[] } | null = null;
/** How many world events have already been announced. */
let eventsSeen = 0;

const hud = new Hud((s) => setSpeed(s));
const toasts = new Toasts();
const card = new FollowCard(
  () => unfollow(),
  () => (cameraLocked = true),
);
const panel = new SectionPanel(
  () => {
    panel.close();
    sectionFromFollow = false;
    fitView();
  },
  (id) => (targeting ? addTarget(id) : follow(id)),
  () => fitView(),
);
const spellBar = new SpellBar((id) => startSpell(id));
const picker = new SidePicker((side) => startGame(side));

function setSpeed(s: Speed): void {
  if (picker.isOpen) return;
  speed = s;
}

function fitView(): void {
  const w = innerWidth - panel.coverWidth;
  cam.resize(w, innerHeight - panel.coverHeight);
  placeTopbar();
}

/** Centre the top bar over the visible map, clear of the side panel and the follow card. */
function placeTopbar(): void {
  const w = innerWidth - panel.coverWidth;
  const half = topbar.offsetWidth / 2;
  const cardRight = followId ? 270 : 0;
  const left = `${Math.max(w / 2, cardRight + half + 10)}px`;
  topbar.style.left = left;
  targetHint.style.left = left;
  document.querySelector<HTMLDivElement>('#spellbar')!.style.left = `${w / 2}px`;
}

function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  fitView();
}

function newCity(next: number): void {
  seed = next;
  world = generateWorld(seed);
  eventsSeen = 0;
  cancelTargeting();
  unfollow();
  panel.close();
  fitView();
  cam.fit(world.map.width, world.map.height);
  history.replaceState(null, '', `?seed=${seed}`);
  speed = 0;
  picker.open();
}

function startGame(side: Side): void {
  chooseSide(world, side);
  speed = 1;
  const label = SIDE_LABEL[side];
  toasts.show(`你是${label.name}。居民的${label.source}會為你帶來力量，點下方法術施展。`, side, 6000);
}

function follow(id: string): void {
  followId = id;
  cameraLocked = true;
}

function unfollow(): void {
  followId = null;
  cameraLocked = false;
  card.hide();
  if (sectionFromFollow) panel.close();
  sectionFromFollow = false;
}

function openBuilding(id: string): void {
  panel.open(world.buildings[id]);
  sectionFromFollow = false;
  fitView();
}

// --- Spells: pick a spell, then its targets, then cast. ---

function startSpell(spellId: string): void {
  if (picker.isOpen) return;
  if (targeting?.spellId === spellId) return cancelTargeting();
  const spell = spellById(spellId);
  if (spell.target === 'city') {
    cancelTargeting();
    return cast(spellId, []);
  }
  targeting = { spellId, picked: [] };
  updateTargetHint();
}

function addTarget(residentId: string): void {
  if (!targeting) return;
  const spell = spellById(targeting.spellId);
  if (targeting.picked.includes(residentId)) return;
  targeting.picked.push(residentId);
  const need = spell.target === 'two' ? 2 : 1;
  if (targeting.picked.length >= need) {
    const { spellId, picked } = targeting;
    cancelTargeting();
    cast(spellId, picked);
  } else {
    updateTargetHint();
  }
}

function cast(spellId: string, targets: string[]): void {
  const spell = spellById(spellId);
  const result = castSpell(world, spellId, targets);
  const now = performance.now() / 1000;
  if (!result.ok) {
    toasts.show(`${spell.name}：${result.reason}`, 'warn');
    return;
  }
  if (spell.target === 'city') fx.add({ kind: 'wave', residentId: null, side: spell.side }, now);
  for (const id of targets) fx.add({ kind: 'burst', residentId: id, side: spell.side }, now);
  // Same words at the same spot read once: one line for a pair, "×N" for a building.
  const groups = new Map<string, { residentId: string | null; text: string; n: number }>();
  for (const f of result.feedback) {
    const loc = f.residentId ? world.residents[f.residentId]?.location : undefined;
    const spot = spell.target === 'two' ? 'pair' : loc?.kind === 'building' ? loc.buildingId : String(f.residentId);
    const key = `${spot}|${f.text}`;
    const g = groups.get(key);
    if (g) g.n++;
    else groups.set(key, { residentId: f.residentId, text: f.text, n: 1 });
  }
  [...groups.values()].forEach((g, i) => {
    const text = g.n > 1 && spell.target !== 'two' ? `${g.text} ×${g.n}` : g.text;
    fx.add({ kind: 'text', residentId: g.residentId, text, side: spell.side }, now + Math.min(i, 8) * 0.2);
  });
}

function cancelTargeting(): void {
  targeting = null;
  updateTargetHint();
}

function updateTargetHint(): void {
  canvas.classList.toggle('targeting', targeting !== null);
  targetHint.hidden = targeting === null;
  if (!targeting) return;
  const spell = spellById(targeting.spellId);
  const which = spell.target === 'two' ? (targeting.picked.length === 0 ? '選第一位居民' : '再選第二位居民') : '選一位居民';
  targetHint.textContent = `${spell.name}：${which}（地圖或剖面圖上點人；點大樓可打開剖面）· 右鍵或 Esc 取消`;
}

function handleMapClick(sx: number, sy: number): void {
  let best: ResidentMark | null = null;
  let bestD = Infinity;
  for (const m of marks) {
    const d = Math.hypot(m.x - sx, m.y - sy);
    if (d <= Math.max(10, m.r + 5) && d < bestD) {
      best = m;
      bestD = d;
    }
  }
  if (best) {
    if (targeting) addTarget(best.id);
    else follow(best.id);
    return;
  }
  const w = cam.screenToWorld(sx, sy);
  const hit = Object.values(world.buildings).find(
    (b) => w.x >= b.footprint.x && w.x < b.footprint.x + b.footprint.w && w.y >= b.footprint.y && w.y < b.footprint.y + b.footprint.h,
  );
  if (hit) openBuilding(hit.id);
}

// --- Map input: drag to pan, wheel to zoom, click to select. ---
let dragStart: { x: number; y: number } | null = null;
let last: { x: number; y: number } | null = null;
let dragged = false;

canvas.addEventListener('pointerdown', (e) => {
  if (e.button === 2) return;
  canvas.setPointerCapture(e.pointerId);
  dragStart = last = { x: e.clientX, y: e.clientY };
  dragged = false;
  canvas.classList.add('dragging');
});

canvas.addEventListener('pointermove', (e) => {
  if (!last || !dragStart) return;
  const cur = { x: e.clientX, y: e.clientY };
  if (Math.hypot(cur.x - dragStart.x, cur.y - dragStart.y) > 6) dragged = true;
  if (dragged) {
    cam.panBy(cur.x - last.x, cur.y - last.y);
    cameraLocked = false;
    cam.clampTo(world.map.width, world.map.height);
  }
  last = cur;
});

canvas.addEventListener('pointerup', (e) => {
  if (!dragStart) return;
  const wasClick = !dragged;
  dragStart = last = null;
  canvas.classList.remove('dragging');
  if (wasClick) handleMapClick(e.clientX, e.clientY);
});

addEventListener('contextmenu', (e) => {
  if (targeting) {
    e.preventDefault();
    cancelTargeting();
  }
});

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    cam.zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
    cam.clampTo(world.map.width, world.map.height);
  },
  { passive: false },
);

addEventListener('keydown', (e) => {
  if (picker.isOpen) return;
  const step = 40;
  const pan = (dx: number, dy: number) => {
    cam.panBy(dx, dy);
    cameraLocked = false;
  };
  switch (e.key) {
    case 'ArrowLeft': case 'a': pan(step, 0); break;
    case 'ArrowRight': case 'd': pan(-step, 0); break;
    case 'ArrowUp': case 'w': pan(0, step); break;
    case 'ArrowDown': case 's': pan(0, -step); break;
    case '+': case '=': cam.zoomAt(1.2, cam.viewW / 2, cam.viewH / 2); break;
    case '-': cam.zoomAt(1 / 1.2, cam.viewW / 2, cam.viewH / 2); break;
    case ' ': setSpeed(speed === 0 ? 1 : 0); break;
    case '1': setSpeed(1); break;
    case '2': setSpeed(4); break;
    case '3': setSpeed(16); break;
    case '4': case '5': case '6': case '7': case '8': {
      const id = spellBar.spellAt(Number(e.key) - 4);
      if (id) startSpell(id);
      break;
    }
    case 'f': cam.fit(world.map.width, world.map.height); break;
    case 'n': newCity(Math.floor(Math.random() * 1e6)); break;
    case 'Escape':
      if (targeting) cancelTargeting();
      else {
        unfollow();
        panel.close();
        fitView();
      }
      break;
    default: return;
  }
  e.preventDefault();
  cam.clampTo(world.map.width, world.map.height);
});

addEventListener('resize', resize);
resize();
newCity(seed);
hint.textContent = '拖曳平移 · 滾輪縮放 · 點大樓看剖面 · 點居民跟隨 · 空白鍵暫停 · 1/2/3 速度 · 4–8 法術 · Esc 取消';

/** Keep the camera and the cutaway on whoever we are following. */
function trackFollowed(): void {
  if (!followId) return;
  const r = world.residents[followId];
  if (!r) return unfollow();
  const loc = r.location;
  const inside = loc.kind === 'building' && world.buildings[loc.buildingId].type !== 'park';

  if (inside) {
    const b = world.buildings[loc.buildingId];
    if (panel.buildingId !== b.id) {
      panel.open(b);
      sectionFromFollow = true;
      fitView();
    }
    panel.reveal(b, loc.floor);
  } else if (sectionFromFollow) {
    panel.close();
    sectionFromFollow = false;
    fitView();
  }

  if (cameraLocked) {
    let target: { x: number; y: number };
    if (inside) {
      const f = world.buildings[loc.buildingId].footprint;
      target = { x: f.x + f.w / 2, y: f.y + f.h / 2 };
    } else {
      target = mapPosition(world, r, tickProgress)!;
    }
    cam.x += (target.x - cam.x) * 0.15;
    cam.y += (target.y - cam.y) * 0.15;
  }
}

/** Announce noteworthy new events (crimes, promotions, spells) as toasts. */
function announceEvents(): void {
  while (eventsSeen < world.events.length) {
    const e = world.events[eventsSeen++];
    if (e.drama >= 6 && !e.type.startsWith('spell:')) toasts.show(e.text, 'info', 5000);
    else if (e.type.startsWith('spell:')) toasts.show(e.text, world.player.side, 5000);
  }
}

let lastFrame = performance.now();
let lastCard = 0;
function frame(nowMs: number): void {
  const dt = Math.min(250, nowMs - lastFrame);
  lastFrame = nowMs;
  if (speed > 0) {
    tickProgress += (dt / 1000) * speed;
    let n = 0;
    while (tickProgress >= 1 && n < 64) {
      step(world);
      tickProgress -= 1;
      n++;
    }
    if (n === 64) tickProgress = 0;
  }
  const now = nowMs / 1000;
  fx.prune(now);

  trackFollowed();
  marks = drawMap(ctx, world, cam, {
    alpha: tickProgress,
    selectedId: followId,
    highlightBuildingId: panel.buildingId,
    targetIds: targeting?.picked ?? [],
    fx,
    now,
  });
  panel.draw(world, followId, fx, targeting?.picked ?? []);
  hud.update(world, speed);
  spellBar.update(world, targeting?.spellId ?? null);
  announceEvents();
  placeTopbar();
  if (followId && nowMs - lastCard > 150) {
    card.show(world, world.residents[followId], cameraLocked);
    lastCard = nowMs;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Dev-only handle for poking at the running city from the console.
if (import.meta.env.DEV) {
  Object.assign(window, {
    city: {
      get world() { return world; },
      get marks() { return marks; },
      cam,
      skip(minutes: number) { for (let i = 0; i < minutes; i++) step(world); },
      follow,
      openBuilding,
      cast,
      startSpell,
      addTarget,
    },
  });
}
