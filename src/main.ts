import { Camera } from './render/camera';
import type { CityView3D } from './render3d/cityView3d';
import { FloorBar } from './ui/floorBar';
import { Effects } from './render/fx';
import { type ResidentMark, drawMap } from './render/mapView';
import { mapPosition } from './render/positions';
import { generateWorld } from './sim/cityGen';
import { castBlocker, castSpell, chooseSide, grantPower } from './sim/commands';
import { DRAMA_CHRONICLE } from './sim/events';
import { spellById, spellsFor } from './sim/spells';
import { Rng } from './sim/rng';
import { deserialize } from './sim/save';
import { type IncidentType, startIncident } from './sim/systems/incidents';
import { step } from './sim/tick';
import { dayOf } from './sim/time';
import type { GameEvent, Side, World } from './sim/world';
import { ChronicleView, stamp } from './ui/chronicle';
import { Director, type Focus } from './ui/director';
import { FollowCard } from './ui/followCard';
import { Hud, SIDE_LABEL, type Speed } from './ui/hud';
import { AUTO_SLOT, SaveMenu, saveStore } from './ui/saveMenu';
import { SectionPanel } from './ui/sectionPanel';
import { SidePicker } from './ui/sidePicker';
import { SPELL_KEYS, SpellBar } from './ui/spellBar';
import { AchievementsPanel } from './ui/achievementsPanel';
import { loadProfile, saveProfile } from './ui/profileStore';
import { ACHIEVEMENTS, AchievementTracker, TIERS, type Unlock, rankName, rankOf } from './meta/achievements';
import { Toasts } from './ui/toast';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const ctx = canvas.getContext('2d')!;
const hint = document.querySelector<HTMLDivElement>('#hint')!;
const targetHint = document.querySelector<HTMLDivElement>('#targethint')!;
const topbar = document.querySelector<HTMLDivElement>('#topbar')!;
const caption = document.querySelector<HTMLDivElement>('#caption')!;
const directorBtn = document.querySelector<HTMLButtonElement>('#director')!;
const saveBtn = document.querySelector<HTMLButtonElement>('#savebtn')!;

const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || Math.floor(Math.random() * 1e6);
let world: World = generateWorld(seed);
const cam2d = new Camera();
const canvas3d = document.querySelector<HTMLCanvasElement>('#view3d')!;
/** The 3D city, made the first time it is switched on. */
let view3d: CityView3D | null = null;
const viewBtn = document.querySelector<HTMLButtonElement>('#viewbtn')!;
/** Either view's camera: both pan, zoom and fit the same way, in map tiles. */
type CamLike = Pick<Camera, 'x' | 'y' | 'viewW' | 'viewH' | 'resize' | 'panBy' | 'zoomAt' | 'fit' | 'clampTo'>;
let cam: CamLike = cam2d;
let mode3d = false;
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
/** Where the camera is gliding to when it is not tracking anyone (a building, a street corner). */
let panTarget: { x: number; y: number } | null = null;

/** A spell waiting for its targets. */
let targeting: { spellId: string; picked: string[] } | null = null;
/** How many world events have already been announced. */
let eventsSeen = 0;

const hud = new Hud(
  (s) => setSpeed(s),
  () => openAchievements(),
);
/** The player's achievements and currency (kept in this browser, across cities). */
const tracker = new AchievementTracker(loadProfile());
const toasts = new Toasts();
const director = new Director();
const card = new FollowCard(
  () => unfollow(),
  () => (cameraLocked = true),
  (id) => follow(id),
);
const chronicle = new ChronicleView(
  (e) => goToEvent(e),
  () => placeTopbar(),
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
const floorBar = new FloorBar(
  (delta) => view3d?.floorBy(delta),
  () => closeBuilding(),
);
const picker = new SidePicker(
  (side) => startGame(side),
  () => continueAutosave(),
  () => saves.open(),
);
/** Speed to go back to when the save menu closes. */
let speedBeforeMenu: Speed = 0;
/** The last game day an autosave was written for. */
let autosavedDay = 0;
const saves = new SaveMenu({
  world: () => world,
  canSave: () => !picker.isOpen,
  load: (w) => loadWorld(w),
  message: (text, kind) => toasts.show(text, kind),
  toggled: (open) => {
    if (open) {
      speedBeforeMenu = speed;
      speed = 0;
    } else if (!picker.isOpen) {
      speed = speedBeforeMenu;
    }
  },
});
saveBtn.addEventListener('click', () => saves.open());
const achievements = new AchievementsPanel({
  tracker: () => tracker,
  world: () => world,
  exchange: () => exchangeCurrency(),
  toggled: (open) => {
    if (open) {
      speedBeforeMenu = speed;
      speed = 0;
    } else if (!picker.isOpen) {
      speed = speedBeforeMenu;
    }
  },
});

function openAchievements(): void {
  if (saves.isOpen) return;
  achievements.toggle(world.player.side);
}

/** The world carries the player's rank so spells can be gated by it. */
function syncRank(): void {
  world.player.rank = rankOf(world.player.side, tracker.profile[world.player.side]);
}

function announceUnlocks(list: Unlock[]): void {
  if (list.length === 0) return;
  for (const u of list) {
    const cur = ACHIEVEMENTS.currency[u.side];
    toasts.show(`🏆 達成成就「${u.achievement.name}」（${TIERS[u.achievement.tier].name}）　+${u.reward} ${cur}`, u.side, 6000);
    if (u.newRank) {
      const spells = spellsFor(u.side).filter((s) => s.rank === u.newRank).map((s) => `「${s.name}」`).join('');
      toasts.show(`✨ 升級為「${rankName(u.side, u.newRank)}」！解鎖新法術${spells}`, u.side, 8000);
      fx.add({ kind: 'wave', residentId: null, side: u.side }, performance.now() / 1000);
    }
  }
  syncRank();
  saveProfile(tracker.profile);
}

function exchangeCurrency(): void {
  const side = world.player.side;
  const sp = tracker.profile[side];
  const { cost, power } = ACHIEVEMENTS.exchange;
  if (sp.currency < cost) return;
  const added = grantPower(world, power);
  if (added <= 0) return toasts.show('力量已經滿了', 'warn');
  sp.currency -= cost;
  saveProfile(tracker.profile);
  toasts.show(`用 ${cost} ${ACHIEVEMENTS.currency[side]}換到 ${Math.round(added)} 點力量`, side);
}
// Closing the tab keeps the city: it is what "continue" on the opening screen picks up.
addEventListener('pagehide', () => {
  if (!picker.isOpen) saves.autosave(world);
});

function setSpeed(s: Speed): void {
  if (picker.isOpen || saves.isOpen || achievements.isOpen) return;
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
  const left = `${Math.max(w / 2, half + 10)}px`;
  topbar.style.left = left;
  targetHint.style.left = left;
  document.querySelector<HTMLDivElement>('#alerts')!.style.left = left;
  // The spell bar and the director's caption sit clear of the chronicle in the bottom-left corner.
  const spellbar = document.querySelector<HTMLDivElement>('#spellbar')!;
  const chronRight = chronicle.collapsed ? 0 : 320;
  // Two rows of spells when one row would run under the chronicle or the cutaway.
  spellbar.classList.remove('wrap');
  if (spellbar.offsetWidth > w - chronRight - 20) spellbar.classList.add('wrap');
  const bottomLeft = `${Math.max(w / 2, chronRight + spellbar.offsetWidth / 2 + 10)}px`;
  spellbar.style.left = bottomLeft;
  caption.style.left = bottomLeft;
  document.documentElement.style.setProperty('--chron', `${chronicle.height + 10}px`);
  // Toasts stay over the map, not over the people in the cutaway.
  document.querySelector<HTMLDivElement>('#toasts')!.style.right = `${panel.coverWidth + 14}px`;
}

function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  view3d?.resize(innerWidth, innerHeight, dpr);
  fitView();
}

/** Swap in a city (new or loaded) and clear everything tied to the old one. */
function resetView(next: World): void {
  world = next;
  seed = world.seed;
  eventsSeen = world.events.length;
  autosavedDay = dayOf(world.time);
  tracker.begin(world);
  director.reset();
  chronicle.reset();
  fx.list.length = 0;
  panTarget = null;
  cancelTargeting();
  unfollow();
  closeBuilding();
  fitView();
  cam.fit(world.map.width, world.map.height);
  history.replaceState(null, '', `?seed=${seed}`);
}

function newCity(next: number): void {
  resetView(generateWorld(next));
  speed = 0;
  picker.open();
}

/** A loaded city starts paused, so the player can look around first. */
function loadWorld(next: World): void {
  resetView(next);
  syncRank();
  picker.close();
  speed = 0;
  speedBeforeMenu = 0;
}

function continueAutosave(): void {
  const stored = saveStore.read(AUTO_SLOT);
  if (!stored) return;
  try {
    loadWorld(deserialize(stored.data).world);
    toasts.show('繼續上次的城市。按空白鍵開始。', 'info');
  } catch (e) {
    toasts.show(`讀取失敗：${(e as Error).message}`, 'warn');
  }
}

function startGame(side: Side): void {
  chooseSide(world, side);
  syncRank();
  speed = 1;
  const label = SIDE_LABEL[side];
  toasts.show(`你是${label.name}。居民的${label.source}會為你帶來力量，點下方法術施展。`, side, 6000);
}

function follow(id: string): void {
  // In 3D, starting to follow someone zooms in close enough to see them.
  if (mode3d && view3d && followId !== id && view3d.cam.dist > 18) view3d.cam.glide(view3d.cam.lift, 16);
  followId = id;
  cameraLocked = true;
  panTarget = null;
}

function unfollow(): void {
  followId = null;
  cameraLocked = false;
  card.hide();
  if (sectionFromFollow) closeBuilding();
  sectionFromFollow = false;
}

/** Look inside a building: the cutaway panel on the 2D map, lowered walls in 3D. */
function openBuilding(id: string, level?: number): void {
  sectionFromFollow = false;
  if (view3d && mode3d) {
    view3d.open(world, id, level);
    const f = world.buildings[id].footprint;
    if (!cameraLocked) panTarget = { x: f.x + f.w / 2, y: f.y + f.h / 2 };
    return;
  }
  panel.open(world.buildings[id]);
  fitView();
}

function closeBuilding(): void {
  panel.close();
  view3d?.close();
  fitView();
}

/** The building being looked into, in whichever view. */
function openBuildingId(): string | null {
  return mode3d ? (view3d?.cutId ?? null) : panel.buildingId;
}

async function setMode3d(on: boolean): Promise<void> {
  if (on && !view3d) {
    // Three.js is only downloaded the first time 3D is switched on.
    viewBtn.disabled = true;
    try {
      const { CityView3D } = await import('./render3d/cityView3d');
      view3d = new CityView3D(canvas3d);
    } catch (e) {
      toasts.show(`這台裝置無法顯示 3D：${(e as Error).message}`, 'warn');
      return;
    } finally {
      viewBtn.disabled = false;
    }
    view3d.resize(innerWidth, innerHeight, window.devicePixelRatio || 1);
  }
  const was = openBuildingId();
  closeBuilding();
  mode3d = on;
  localStorage.setItem('godevil.view', on ? '3d' : '2d');
  document.body.classList.toggle('mode3d', on);
  canvas3d.hidden = !on;
  viewBtn.classList.toggle('on', on);
  viewBtn.textContent = on ? '🗺 平面' : '🧊 3D';
  const prev = { x: cam.x, y: cam.y };
  cam = on ? view3d!.cam : cam2d;
  fitView();
  cam.fit(world.map.width, world.map.height);
  if (was) {
    cam.x = prev.x;
    cam.y = prev.y;
    if (world.buildings[was].type !== 'park') openBuilding(was);
  }
  hint.textContent = on ? HINT_3D : HINT_2D;
}
viewBtn.addEventListener('click', () => void setMode3d(!mode3d));

/** Show where an event happened: follow its main character, or go to the place. */
function goToEvent(e: GameEvent): void {
  const actor = e.actors.find((id) => world.residents[id]);
  if (actor) return follow(actor);
  unfollow();
  const where = e.where;
  if (where?.kind === 'building') {
    const b = world.buildings[where.buildingId];
    if (b.type !== 'park') openBuilding(b.id);
    panTarget = { x: b.footprint.x + b.footprint.w / 2, y: b.footprint.y + b.footprint.h / 2 };
  } else if (where?.kind === 'street') {
    panTarget = { x: where.x + 0.5, y: where.y + 0.5 };
  } else {
    closeBuilding();
    cam.fit(world.map.width, world.map.height);
  }
}

// --- Director mode: the camera picks what to watch until the player takes over. ---

/** Input right after toggling (moving the mouse off the button) shouldn't pause the director at once. */
let directorGraceUntil = 0;

function toggleDirector(): void {
  director.setEnabled(!director.enabled);
  directorGraceUntil = performance.now() + 1500;
  if (director.enabled) {
    toasts.show('導演模式：鏡頭會自動帶你看城裡發生的事。動一下滑鼠或按鍵就交還控制，閒置 30 秒後繼續。', 'info', 5000);
  } else {
    caption.hidden = true;
  }
}

function applyFocus(f: Focus): void {
  if (f.kind === 'event') {
    goToEvent(f.event);
    caption.textContent = `🎬 ${stamp(f.event.time)}　${f.event.text}`;
  } else {
    follow(f.id);
    caption.textContent = `🎬 ${world.residents[f.id].name}：${f.reason}`;
  }
}

function updateDirector(nowMs: number): void {
  const focus = director.update(world, nowMs);
  if (focus) applyFocus(focus);
  const wait = director.pausedFor(nowMs);
  directorBtn.classList.toggle('on', director.enabled && wait === 0);
  directorBtn.classList.toggle('paused', wait > 0);
  directorBtn.textContent = wait > 0 ? `🎬 ${Math.ceil(wait / 1000)} 秒後繼續` : '🎬 導演';
  caption.hidden = !director.enabled || wait > 0 || !director.focus;
}

directorBtn.addEventListener('click', () => toggleDirector());
// Any input hands the camera back to the player for a while.
const interrupt = () => {
  const now = performance.now();
  if (now >= directorGraceUntil) director.interrupt(now);
};
addEventListener('pointerdown', (e) => {
  if (e.target !== directorBtn) interrupt();
}, true);
addEventListener('pointermove', (e) => {
  if (e.movementX !== 0 || e.movementY !== 0) interrupt();
});
addEventListener('wheel', interrupt, { passive: true });
addEventListener('keydown', (e) => {
  if (e.key !== 'v') interrupt();
}, true);

// --- Spells: pick a spell, then its targets, then cast. ---

function startSpell(spellId: string): void {
  if (picker.isOpen) return;
  if (targeting?.spellId === spellId) return cancelTargeting();
  const spell = spellById(spellId);
  const blocker = castBlocker(world, spellId);
  if (blocker) {
    cancelTargeting();
    return toasts.show(`${spell.name}：${blocker}`, 'warn');
  }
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
  // Building spells: picking someone means picking where they are.
  if (spell.target === 'building' && world.residents[residentId]) {
    const loc = world.residents[residentId].location;
    if (loc.kind !== 'building') return;
    residentId = loc.buildingId;
  }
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
  announceUnlocks(tracker.onCast(world, spellId, Date.now()));
  if (spell.target === 'city') fx.add({ kind: 'wave', residentId: null, side: spell.side }, now);
  for (const id of targets) if (world.residents[id]) fx.add({ kind: 'burst', residentId: id, side: spell.side }, now);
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
  if (spell.target === 'building') {
    targetHint.textContent = `${spell.name}：在地圖上點一棟大樓（或剖面圖裡的人）· 右鍵或 Esc 取消`;
    return;
  }
  const which = spell.target === 'two' ? (targeting.picked.length === 0 ? '選第一位居民' : '再選第二位居民') : '選一位居民';
  targetHint.textContent = `${spell.name}：${which}（地圖或剖面圖上點人；點大樓可打開剖面）· 右鍵或 Esc 取消`;
}

function handleMapClick(sx: number, sy: number): void {
  const pickBuilding = targeting && spellById(targeting.spellId).target === 'building';
  let best: ResidentMark | null = null;
  let bestD = Infinity;
  for (const m of marks) {
    const d = Math.hypot(m.x - sx, m.y - sy);
    if (d <= Math.max(10, m.r + 5) && d < bestD) {
      best = m;
      bestD = d;
    }
  }
  if (best && !pickBuilding) {
    if (targeting) addTarget(best.id);
    else follow(best.id);
    return;
  }
  let hit: World['buildings'][string] | undefined;
  if (mode3d && view3d) {
    const id = view3d.buildingAt(sx, sy);
    hit = id ? world.buildings[id] : undefined;
  } else {
    const w = cam2d.screenToWorld(sx, sy);
    hit = Object.values(world.buildings).find(
      (b) => w.x >= b.footprint.x && w.x < b.footprint.x + b.footprint.w && w.y >= b.footprint.y && w.y < b.footprint.y + b.footprint.h,
    );
  }
  if (hit && pickBuilding) addTarget(hit.id);
  else if (hit && mode3d && hit.id === view3d?.cutId) return;
  else if (hit && !(mode3d && hit.type === 'park')) openBuilding(hit.id);
  else if (!hit && mode3d) closeBuilding();
}

// --- Map input: drag to pan, wheel to zoom, click to select. ---
let dragStart: { x: number; y: number } | null = null;
let last: { x: number; y: number } | null = null;
let dragged = false;
/** In 3D, dragging with the right button (or Shift held) turns the camera. */
let rotating = false;
/** Whether the last right-button press turned the camera (then it is not a "cancel" click). */
let rightDragged = false;

canvas.addEventListener('pointerdown', (e) => {
  if (e.button === 2 && !mode3d) return;
  canvas.setPointerCapture(e.pointerId);
  dragStart = last = { x: e.clientX, y: e.clientY };
  dragged = false;
  rotating = mode3d && (e.button === 2 || e.button === 1 || e.shiftKey);
  if (e.button === 2) rightDragged = false;
  canvas.classList.add('dragging');
});

canvas.addEventListener('pointermove', (e) => {
  if (!last || !dragStart) {
    if (mode3d && view3d) {
      // Hovering: buildings light up, people and buildings get a pointer.
      const overPerson = marks.some((m) => Math.hypot(m.x - e.clientX, m.y - e.clientY) <= Math.max(10, m.r + 5));
      const overBuilding = view3d.hover(e.clientX, e.clientY);
      canvas.classList.toggle('hovering', !!(overPerson || overBuilding));
    }
    return;
  }
  const cur = { x: e.clientX, y: e.clientY };
  if (Math.hypot(cur.x - dragStart.x, cur.y - dragStart.y) > 6) dragged = true;
  if (dragged && rotating && view3d) {
    view3d.cam.rotateBy(-(cur.x - last.x) * 0.008, (cur.y - last.y) * 0.006);
    rightDragged = true;
  } else if (dragged) {
    cam.panBy(cur.x - last.x, cur.y - last.y);
    cameraLocked = false;
    panTarget = null;
    cam.clampTo(world.map.width, world.map.height);
  }
  last = cur;
});

canvas.addEventListener('pointerleave', () => view3d?.hover(null));

canvas.addEventListener('pointerup', (e) => {
  if (!dragStart) return;
  const wasClick = !dragged && !rotating;
  dragStart = last = null;
  rotating = false;
  canvas.classList.remove('dragging');
  if (wasClick && e.button === 0) handleMapClick(e.clientX, e.clientY);
  else if (mode3d && e.button === 2 && !rightDragged && targeting) cancelTargeting();
});

addEventListener('contextmenu', (e) => {
  // In 3D the right button turns the camera; a right click without turning cancels on release instead.
  if (mode3d && e.target === canvas) return e.preventDefault();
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
  if (saves.isOpen) {
    if (e.key === 'Escape') saves.close();
    return;
  }
  if (achievements.isOpen) {
    if (e.key === 'Escape' || e.key === 'h') achievements.close();
    return;
  }
  if (picker.isOpen) return;
  const step = 40;
  const pan = (dx: number, dy: number) => {
    cam.panBy(dx, dy);
    cameraLocked = false;
    panTarget = null;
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
    case 'h': openAchievements(); break;
    case '4': case '5': case '6': case '7': case '8': case '9': case '0': {
      const id = spellBar.spellAt(SPELL_KEYS.indexOf(e.key));
      if (id) startSpell(id);
      break;
    }
    case 'f': cam.fit(world.map.width, world.map.height); break;
    case 't': void setMode3d(!mode3d); break;
    case 'q': if (!view3d || !mode3d) return; view3d.cam.rotateBy(Math.PI / 8, 0); break;
    case 'e': if (!view3d || !mode3d) return; view3d.cam.rotateBy(-Math.PI / 8, 0); break;
    case 'PageUp': case ']': if (!view3d?.cutId || !mode3d) return; view3d.floorBy(1); break;
    case 'PageDown': case '[': if (!view3d?.cutId || !mode3d) return; view3d.floorBy(-1); break;
    case 'c': chronicle.toggle(); break;
    case 'v': toggleDirector(); break;
    case 'n': newCity(Math.floor(Math.random() * 1e6)); break;
    case 'Escape':
      if (targeting) cancelTargeting();
      else {
        unfollow();
        closeBuilding();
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
const HINT_2D = '拖曳平移 · 滾輪縮放 · 點大樓看剖面 · 點居民跟隨 · 空白鍵暫停 · 1/2/3 速度 · 4–8 法術 · C 大事記 · V 導演 · T 3D · Esc 取消';
const HINT_3D = '拖曳平移 · 右鍵拖曳旋轉（或 Q/E） · 滾輪縮放 · 點大樓放下牆壁 · [ ] 換樓層 · 點居民跟隨 · T 平面地圖 · Esc 取消';
hint.textContent = HINT_2D;
// 3D is the main view; the flat map is there for slow machines and for those who prefer it.
if ((params.get('view') ?? localStorage.getItem('godevil.view') ?? '3d') === '3d') void setMode3d(true);

/** Keep the camera and the cutaway on whoever we are following. */
function trackFollowed(): void {
  if (!followId) {
    if (panTarget) {
      cam.x += (panTarget.x - cam.x) * 0.12;
      cam.y += (panTarget.y - cam.y) * 0.12;
      if (Math.hypot(panTarget.x - cam.x, panTarget.y - cam.y) < 0.05) panTarget = null;
    }
    return;
  }
  const r = world.residents[followId];
  if (!r) return unfollow();
  const loc = r.location;
  const inside = loc.kind === 'building' && world.buildings[loc.buildingId].type !== 'park';

  if (inside && mode3d && view3d) {
    const b = world.buildings[loc.buildingId];
    if (view3d.cutId !== b.id) {
      view3d.open(world, b.id, loc.floor);
      sectionFromFollow = true;
    } else if (view3d.cutLevel !== loc.floor) {
      view3d.showFloor(loc.floor);
    }
  } else if (inside) {
    const b = world.buildings[loc.buildingId];
    if (panel.buildingId !== b.id) {
      panel.open(b);
      sectionFromFollow = true;
      fitView();
    }
    panel.reveal(b, loc.floor);
  } else if (sectionFromFollow) {
    closeBuilding();
    sectionFromFollow = false;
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

/** Announce big new events as toasts (the director's caption covers them while it is driving). */
function announceEvents(nowMs: number): void {
  const directing = director.enabled && director.pausedFor(nowMs) === 0;
  while (eventsSeen < world.events.length) {
    const e = world.events[eventsSeen++];
    if (e.type.startsWith('spell:')) toasts.show(e.text, world.player.side, 5000);
    else if (e.drama >= DRAMA_CHRONICLE && !directing) toasts.show(e.text, 'info', 5000);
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
    // Autosave once a game day, just after midnight.
    if (dayOf(world.time) !== autosavedDay) {
      autosavedDay = dayOf(world.time);
      saves.autosave(world);
    }
  }
  const now = nowMs / 1000;
  fx.prune(now);

  if (!picker.isOpen) updateDirector(nowMs);
  trackFollowed();
  if (mode3d && view3d) {
    marks = view3d.render(world, ctx, { alpha: tickProgress, selectedId: followId, targetIds: targeting?.picked ?? [], fx, now, running: speed > 0, speed });
    floorBar.update(world, view3d.cutId, view3d.cutLevel);
  } else {
    marks = drawMap(ctx, world, cam2d, {
      alpha: tickProgress,
      selectedId: followId,
      highlightBuildingId: panel.buildingId,
      targetIds: targeting?.picked ?? [],
      fx,
      now,
    });
    panel.draw(world, followId, fx, targeting?.picked ?? []);
    floorBar.update(world, null, 0);
  }
  hud.update(world, speed);
  spellBar.update(world, targeting?.spellId ?? null);
  announceEvents(nowMs);
  if (!picker.isOpen) announceUnlocks(tracker.update(world, Date.now()));
  achievements.draw(nowMs);
  chronicle.update(world);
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
      get cam() { return cam; },
      get view3d() { return view3d; },
      setMode3d,
      skip(minutes: number) { for (let i = 0; i < minutes; i++) step(world); },
      follow,
      openBuilding,
      cast,
      startSpell,
      addTarget,
      director,
      goToEvent,
      saves,
      load: loadWorld,
      /** Start an incident now: 'fire' | 'blackout' | 'typhoon' | 'market', optionally at a building. */
      incident(type: IncidentType, buildingId?: string) {
        const rng = new Rng(world.rngState);
        const inc = startIncident(world, rng, type, buildingId);
        world.rngState = rng.getState();
        return inc;
      },
    },
  });
}
