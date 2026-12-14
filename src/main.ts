import { Camera } from './render/camera';
import { type ResidentMark, drawMap } from './render/mapView';
import { mapPosition } from './render/positions';
import { generateWorld } from './sim/cityGen';
import { step } from './sim/tick';
import type { World } from './sim/world';
import { FollowCard } from './ui/followCard';
import { Hud, type Speed } from './ui/hud';
import { SectionPanel } from './ui/sectionPanel';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const ctx = canvas.getContext('2d')!;
const hint = document.querySelector<HTMLDivElement>('#hint')!;

const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || Math.floor(Math.random() * 1e6);
let world: World = generateWorld(seed);
const cam = new Camera();

/** Simulation speed: ticks (game minutes) per real second; 0 is paused. */
let speed: Speed = 1;
/** Fraction of the next tick already elapsed (for smooth drawing). */
let tickProgress = 0;

/** Who we follow, and whether the camera tracks them. */
let followId: string | null = null;
let cameraLocked = false;
/** Whether the open section panel was opened by following someone into a building. */
let sectionFromFollow = false;
let marks: ResidentMark[] = [];

const hud = new Hud((s) => setSpeed(s));
const card = new FollowCard(
  () => unfollow(),
  () => (cameraLocked = true),
);
const panel = new SectionPanel(
  () => {
    panel.close();
    sectionFromFollow = false;
  },
  (id) => follow(id),
  () => fitView(),
);

function setSpeed(s: Speed): void {
  speed = s;
}

const topbar = document.querySelector<HTMLDivElement>('#topbar')!;

function fitView(): void {
  const w = innerWidth - panel.coverWidth;
  cam.resize(w, innerHeight - panel.coverHeight);
  placeTopbar();
}

/** Centre the top bar over the visible map, clear of the side panel and the follow card. */
function placeTopbar(): void {
  const w = innerWidth - panel.coverWidth;
  const half = topbar.offsetWidth / 2;
  const cardRight = followId && innerWidth > 700 ? 270 : 0;
  topbar.style.left = `${Math.max(w / 2, cardRight + half + 10)}px`;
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
  unfollow();
  panel.close();
  fitView();
  cam.fit(world.map.width, world.map.height);
  history.replaceState(null, '', `?seed=${seed}`);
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
    follow(best.id);
    return;
  }
  const w = cam.screenToWorld(sx, sy);
  const hit = Object.values(world.buildings).find(
    (b) => w.x >= b.footprint.x && w.x < b.footprint.x + b.footprint.w && w.y >= b.footprint.y && w.y < b.footprint.y + b.footprint.h,
  );
  if (hit) openBuilding(hit.id);
}

// --- Map input: drag to pan, pinch/wheel to zoom, tap to select. ---
const pointers = new Map<number, { x: number; y: number }>();
let pinchDist = 0;
let dragStart: { x: number; y: number } | null = null;
let dragged = false;

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    dragStart = { x: e.clientX, y: e.clientY };
    dragged = false;
  } else {
    dragged = true; // a second finger means this is not a tap
  }
  canvas.classList.add('dragging');
});

canvas.addEventListener('pointermove', (e) => {
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  const cur = { x: e.clientX, y: e.clientY };
  if (dragStart && Math.hypot(cur.x - dragStart.x, cur.y - dragStart.y) > 6) dragged = true;
  if (pointers.size === 1 && dragged) {
    cam.panBy(cur.x - prev.x, cur.y - prev.y);
    cameraLocked = false;
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.entries()].map(([id, p]) => (id === e.pointerId ? cur : p));
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchDist > 0) cam.zoomAt(dist / pinchDist, (a.x + b.x) / 2, (a.y + b.y) / 2);
    pinchDist = dist;
  }
  pointers.set(e.pointerId, cur);
  cam.clampTo(world.map.width, world.map.height);
});

const release = (e: PointerEvent) => {
  const wasTap = pointers.size === 1 && !dragged && e.type === 'pointerup';
  pointers.delete(e.pointerId);
  pinchDist = 0;
  if (pointers.size === 0) {
    canvas.classList.remove('dragging');
    dragStart = null;
  }
  if (wasTap) handleMapClick(e.clientX, e.clientY);
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);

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
  if (e.target instanceof HTMLInputElement) return;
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
    case 'f': cam.fit(world.map.width, world.map.height); break;
    case 'n': newCity(Math.floor(Math.random() * 1e6)); break;
    case 'Escape': unfollow(); panel.close(); fitView(); break;
    default: return;
  }
  e.preventDefault();
  cam.clampTo(world.map.width, world.map.height);
});

addEventListener('resize', resize);
resize();
newCity(seed);
hint.textContent = '拖曳平移 · 滾輪縮放 · 點大樓看剖面 · 點居民跟隨 · 空白鍵暫停 · 1/2/3 速度 · Esc 取消';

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
    // They stepped outside: back to the map.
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

let last = performance.now();
let lastCard = 0;
function frame(now: number): void {
  const dt = Math.min(250, now - last);
  last = now;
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

  trackFollowed();
  marks = drawMap(ctx, world, cam, {
    alpha: tickProgress,
    selectedId: followId,
    highlightBuildingId: panel.buildingId,
  });
  panel.draw(world, followId);
  hud.update(world, speed);
  placeTopbar();
  if (followId && now - lastCard > 150) {
    card.show(world, world.residents[followId], cameraLocked);
    lastCard = now;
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
    },
  });
}
