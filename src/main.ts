import { Camera } from './render/camera';
import { drawMap } from './render/mapView';
import { generateWorld } from './sim/cityGen';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const ctx = canvas.getContext('2d')!;
const hud = document.querySelector<HTMLDivElement>('#hud')!;

const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || Math.floor(Math.random() * 1e6);
let world = generateWorld(seed);
const cam = new Camera();

function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cam.resize(innerWidth, innerHeight);
}

function newCity(next: number): void {
  seed = next;
  world = generateWorld(seed);
  cam.fit(world.map.width, world.map.height);
  history.replaceState(null, '', `?seed=${seed}`);
  hud.textContent = `種子 ${seed} · ${Object.keys(world.buildings).length} 棟建築 · 拖曳平移、滾輪縮放、F 置中、N 新城市`;
}

// Pointer drag to pan; two-finger pinch to zoom on touch screens.
const pointers = new Map<number, { x: number; y: number }>();
let pinchDist = 0;

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.classList.add('dragging');
});

canvas.addEventListener('pointermove', (e) => {
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  const cur = { x: e.clientX, y: e.clientY };
  if (pointers.size === 1) {
    cam.panBy(cur.x - prev.x, cur.y - prev.y);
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
  pointers.delete(e.pointerId);
  pinchDist = 0;
  if (pointers.size === 0) canvas.classList.remove('dragging');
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
  const step = 40;
  switch (e.key) {
    case 'ArrowLeft': case 'a': cam.panBy(step, 0); break;
    case 'ArrowRight': case 'd': cam.panBy(-step, 0); break;
    case 'ArrowUp': case 'w': cam.panBy(0, step); break;
    case 'ArrowDown': case 's': cam.panBy(0, -step); break;
    case '+': case '=': cam.zoomAt(1.2, cam.viewW / 2, cam.viewH / 2); break;
    case '-': cam.zoomAt(1 / 1.2, cam.viewW / 2, cam.viewH / 2); break;
    case 'f': cam.fit(world.map.width, world.map.height); break;
    case 'n': newCity(Math.floor(Math.random() * 1e6)); break;
    default: return;
  }
  cam.clampTo(world.map.width, world.map.height);
});

addEventListener('resize', resize);
resize();
newCity(seed);

function frame(): void {
  drawMap(ctx, world, cam);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
