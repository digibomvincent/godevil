import { activeIncidents } from '../sim/systems/incidents';
import { contribution } from '../sim/systems/power';
import { seasonOf, solarHour } from '../sim/time';
import type { Tile, World } from '../sim/world';
import type { Camera } from './camera';
import { Effects, SIDE_COLOR, TextStack, drawAura, drawBurst, drawFloatText, drawWave } from './fx';
import { apparitionAlpha, drawApparition, drawFlames, drawRain, drawSmoke, hazardTag } from './hazards';
import { mapPosition } from './positions';
import { BUILDING_COLOR, JOB_COLOR, MOMENT_ICON, SEASON_GROUND, darkness, hash } from './style';

const TILE_COLOR: Record<Tile, string> = {
  road: '#3b3f4a',
  sidewalk: '#9ea3ad',
  building: '#000', // drawn per building below
  park: '#6fae5f',
  empty: '#c9d6a3',
};

export interface MapOptions {
  /** Fraction of the next tick already elapsed, for smooth walking. */
  alpha: number;
  selectedId: string | null;
  highlightBuildingId: string | null;
  /** Residents picked as spell targets so far. */
  targetIds: string[];
  fx: Effects;
  /** Seconds, for animation. */
  now: number;
}

/** A resident drawn this frame, in screen pixels (for click hit-testing). */
export interface ResidentMark {
  id: string;
  x: number;
  y: number;
  r: number;
}

/** Draw the top-down city. Reads the world snapshot only; never mutates it. */
export function drawMap(
  ctx: CanvasRenderingContext2D,
  world: World,
  cam: Camera,
  opts: MapOptions,
): ResidentMark[] {
  const { map } = world;
  const s = cam.scale;
  const full = { w: ctx.canvas.width, h: ctx.canvas.height };

  ctx.fillStyle = '#1e2027';
  ctx.fillRect(0, 0, full.w, full.h);

  // Only visit tiles on screen.
  const tl = cam.screenToWorld(0, 0);
  const br = cam.screenToWorld(cam.viewW, cam.viewH);
  const x0 = Math.max(0, Math.floor(tl.x));
  const y0 = Math.max(0, Math.floor(tl.y));
  const x1 = Math.min(map.width - 1, Math.ceil(br.x));
  const y1 = Math.min(map.height - 1, Math.ceil(br.y));

  const ground = SEASON_GROUND[seasonOf(world.time)];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const tile = map.tiles[y * map.width + x];
      if (tile === 'building') continue;
      const p = cam.worldToScreen(x, y);
      ctx.fillStyle = tile === 'park' || tile === 'empty' ? ground[tile] : TILE_COLOR[tile];
      // +1 px hides hairline seams between tiles.
      ctx.fillRect(Math.floor(p.x), Math.floor(p.y), Math.ceil(s) + 1, Math.ceil(s) + 1);
    }
  }

  drawLaneMarks(ctx, world, cam, x0, y0, x1, y1);

  const occupants = new Map<string, number>();
  for (const r of Object.values(world.residents)) {
    if (r.location.kind === 'building') {
      occupants.set(r.location.buildingId, (occupants.get(r.location.buildingId) ?? 0) + 1);
    }
  }

  const buildings = Object.values(world.buildings);
  const incidents = activeIncidents(world);
  const burning = new Set(incidents.filter((i) => i.type === 'fire').flatMap((i) => i.buildingIds));
  const unpowered = new Set(incidents.filter((i) => i.type === 'blackout').flatMap((i) => i.buildingIds));
  for (const b of buildings) {
    const { x, y, w, h } = b.footprint;
    const p = cam.worldToScreen(x, y);
    const bw = w * s;
    const bh = h * s;
    if (!onScreen(cam, p.x, p.y, bw, bh)) continue;

    if (b.type !== 'park') {
      // Taller buildings cast a longer shadow.
      const shadow = Math.min(b.floors.length, 20) * 0.08 * s;
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(p.x + shadow, p.y + shadow, bw, bh);
      ctx.fillStyle = BUILDING_COLOR[b.type];
      ctx.fillRect(p.x, p.y, bw, bh);
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = Math.max(1, s * 0.08);
      ctx.strokeRect(p.x, p.y, bw, bh);
      if (b.type === 'hospital') drawCross(ctx, p.x + bw / 2, p.y + bh / 2, Math.min(bw, bh) * 0.35);
    } else {
      drawTrees(ctx, world.seed, b.footprint, cam, SEASON_GROUND[seasonOf(world.time)]);
    }
  }

  // Night falls over the city; lit windows and people stay readable on top.
  const dark = darkness(solarHour(world.time));
  if (dark > 0) {
    ctx.fillStyle = `rgba(8,12,35,${dark})`;
    ctx.fillRect(0, 0, full.w, full.h);
    for (const b of buildings) {
      if (b.type !== 'park' && !unpowered.has(b.id) && !burning.has(b.id)) {
        drawWindows(ctx, cam, b.id, b.footprint, occupants.get(b.id) ?? 0, b.floors.length, dark);
      }
    }
  }

  for (const b of buildings) {
    const { x, y, w, h } = b.footprint;
    const p = cam.worldToScreen(x, y);
    const bw = w * s;
    const bh = h * s;
    if (!onScreen(cam, p.x, p.y, bw, bh)) continue;

    if (b.id === opts.highlightBuildingId) {
      ctx.strokeStyle = '#ffd84d';
      ctx.lineWidth = Math.max(2, s * 0.15);
      ctx.strokeRect(p.x - 2, p.y - 2, bw + 4, bh + 4);
    }

    const d = cam.worldToScreen(b.entrance.x + 0.5, b.entrance.y + 0.5);
    ctx.fillStyle = '#ffe08a';
    ctx.beginPath();
    ctx.arc(d.x, d.y, Math.max(1.5, s * 0.18), 0, Math.PI * 2);
    ctx.fill();

    if (s >= 10) {
      const n = occupants.get(b.id) ?? 0;
      const floors = b.type === 'park' ? '' : ` · ${b.floors.length}F`;
      const label = `${b.name}${floors}${n > 0 ? ` · ${n}人` : ''}`;
      ctx.font = `${Math.round(Math.min(14, s * 0.7))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tx = p.x + bw / 2;
      const ty = p.y + (b.type === 'park' ? s * 0.6 : bh / 2 + (b.type === 'hospital' ? bh * 0.32 : 0));
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.strokeText(label, tx, ty);
      ctx.fillStyle = '#fff';
      ctx.fillText(label, tx, ty);
    }
  }

  drawHazards(ctx, world, cam, opts.now, burning, unpowered);
  const marks = drawResidents(ctx, world, cam, opts);
  for (const a of world.apparitions) {
    const at = a.where.kind === 'building' ? world.buildings[a.where.buildingId].footprint : null;
    const p = at
      ? cam.worldToScreen(at.x + at.w / 2, at.y + at.h / 2)
      : cam.worldToScreen((a.where as { x: number }).x + 0.5, (a.where as { y: number }).y + 0.5);
    const size = Math.max(36, s * 3.2);
    drawApparition(ctx, a.side, a.rank, p.x, p.y + size * 0.2, size, opts.now, apparitionAlpha(a, world.time, opts.alpha));
  }
  if (incidents.some((i) => i.type === 'typhoon')) drawRain(ctx, 0, 0, full.w, full.h, opts.now);
  drawEffects(ctx, world, cam, opts);
  return marks;
}

/** Burning buildings get flames and smoke; blacked-out ones go dim with a notice. */
function drawHazards(
  ctx: CanvasRenderingContext2D,
  world: World,
  cam: Camera,
  now: number,
  burning: Set<string>,
  unpowered: Set<string>,
): void {
  const s = cam.scale;
  for (const id of unpowered) {
    const { x, y, w, h } = world.buildings[id].footprint;
    const p = cam.worldToScreen(x, y);
    if (!onScreen(cam, p.x, p.y, w * s, h * s)) continue;
    ctx.fillStyle = 'rgba(10,12,25,0.45)';
    ctx.fillRect(p.x, p.y, w * s, h * s);
    if (s >= 6) hazardTag(ctx, '⚡ 停電', p.x + (w * s) / 2, p.y + s * 0.7, 'rgba(60,60,90,0.9)', Math.min(13, s * 0.6));
  }
  for (const id of burning) {
    const { x, y, w, h } = world.buildings[id].footprint;
    const p = cam.worldToScreen(x, y);
    if (!onScreen(cam, p.x - w * s, p.y - h * s * 2, w * s * 3, h * s * 3)) continue;
    ctx.fillStyle = 'rgba(40,20,10,0.35)';
    ctx.fillRect(p.x, p.y, w * s, h * s);
    drawFlames(ctx, p.x, p.y, w * s, h * s * 0.9, Math.max(4, s * 1.1), now, id);
    drawSmoke(ctx, p.x + (w * s) / 2, p.y + s * 0.5, w * s, now, id);
    if (s >= 6) hazardTag(ctx, '🔥 火災', p.x + (w * s) / 2, p.y + h * s - s * 0.6, 'rgba(190,40,20,0.92)', Math.min(13, s * 0.6));
  }
}

/** Spell feedback on the map: bursts and floating text at the target, city-wide waves. */
function drawEffects(ctx: CanvasRenderingContext2D, world: World, cam: Camera, opts: MapOptions): void {
  const stack = new TextStack();
  for (const f of opts.fx.list) {
    if (!Effects.started(f, opts.now)) continue;
    const p = Effects.progress(f, opts.now);
    if (f.kind === 'wave') {
      drawWave(ctx, cam.viewW, cam.viewH, f.side, p);
      continue;
    }
    let pos: { x: number; y: number } | null = null;
    if (f.residentId) {
      const r = world.residents[f.residentId];
      const wp = r && mapPosition(world, r, opts.alpha);
      if (wp) pos = cam.worldToScreen(wp.x, wp.y);
      else if (r?.location.kind === 'building') {
        const fp = world.buildings[r.location.buildingId].footprint;
        pos = cam.worldToScreen(fp.x + fp.w / 2, fp.y + fp.h / 2);
      }
    } else {
      pos = { x: cam.viewW / 2, y: cam.viewH / 2 - 40 };
    }
    if (!pos) continue;
    if (f.kind === 'burst') drawBurst(ctx, pos.x, pos.y, f.side, p);
    else drawFloatText(ctx, pos.x, stack.place(pos.x, pos.y), f.text ?? '', f.side, p);
  }
}

function drawResidents(ctx: CanvasRenderingContext2D, world: World, cam: Camera, opts: MapOptions): ResidentMark[] {
  const marks: ResidentMark[] = [];
  const radius = Math.max(2.5, cam.scale * 0.3);
  let selected: ResidentMark | null = null;
  for (const r of Object.values(world.residents)) {
    const pos = mapPosition(world, r, opts.alpha);
    if (!pos) continue;
    const p = cam.worldToScreen(pos.x, pos.y);
    if (p.x < -10 || p.y < -10 || p.x > cam.viewW + 10 || p.y > cam.viewH + 10) continue;
    const spell = r.modifiers.find((m) => m.side);
    if (spell?.side) drawAura(ctx, p.x, p.y, radius * 3.2, spell.side, opts.now + p.x);
    const feeds = contribution(world, r);
    if (feeds > 0) {
      ctx.strokeStyle = `${SIDE_COLOR[world.player.side].glow}${0.35 + feeds * 0.5})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius + 2.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = JOB_COLOR[r.jobId] ?? '#ccc';
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r.age < 16 ? radius * 0.75 : radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const m = r.moment;
    if (m && m.kind !== 'chat' && m.until > world.time && cam.scale >= 10) {
      ctx.font = `${Math.round(Math.min(16, cam.scale * 0.7))}px system-ui, "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(MOMENT_ICON[m.kind], p.x, p.y - radius - 2);
    }
    const mark = { id: r.id, x: p.x, y: p.y, r: radius };
    marks.push(mark);
    if (r.id === opts.selectedId) selected = mark;
  }
  for (const m of marks) {
    if (!opts.targetIds.includes(m.id)) continue;
    ctx.strokeStyle = SIDE_COLOR[world.player.side].main;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(m.x, m.y, m.r + 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (selected) {
    ctx.strokeStyle = '#ffd84d';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(selected.x, selected.y, selected.r + 4, 0, Math.PI * 2);
    ctx.stroke();
  }
  return marks;
}

function onScreen(cam: Camera, x: number, y: number, w: number, h: number): boolean {
  return !(x > cam.viewW || y > cam.viewH || x + w < 0 || y + h < 0);
}

/** Warm window lights on the roof grid; more people inside → more lights on. */
function drawWindows(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  id: string,
  f: { x: number; y: number; w: number; h: number },
  people: number,
  floors: number,
  dark: number,
): void {
  if (people === 0) return;
  const s = cam.scale;
  const lit = Math.min(0.85, 0.1 + people / (floors * 1.5));
  ctx.fillStyle = `rgba(255,212,128,${Math.min(1, dark * 1.6)})`;
  for (let ty = 0; ty < f.h; ty++) {
    for (let tx = 0; tx < f.w; tx++) {
      if ((hash(id, tx, ty) % 1000) / 1000 > lit) continue;
      const p = cam.worldToScreen(f.x + tx + 0.28, f.y + ty + 0.28);
      ctx.fillRect(p.x, p.y, s * 0.44, s * 0.44);
    }
  }
}

function drawLaneMarks(
  ctx: CanvasRenderingContext2D,
  world: World,
  cam: Camera,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): void {
  if (cam.scale < 8) return;
  const { map } = world;
  const road = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < map.width && y < map.height && map.tiles[y * map.width + x] === 'road';
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = Math.max(1, cam.scale * 0.06);
  ctx.setLineDash([cam.scale * 0.5, cam.scale * 0.5]);
  ctx.beginPath();
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      // A 2-wide road: draw the centre line on the boundary between its two lanes.
      if (road(x, y) && road(x, y + 1) && !road(x, y - 1) && !road(x, y + 2)) {
        const a = cam.worldToScreen(x, y + 1);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(a.x + cam.scale, a.y);
      }
      if (road(x, y) && road(x + 1, y) && !road(x - 1, y) && !road(x + 2, y)) {
        const a = cam.worldToScreen(x + 1, y);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(a.x, a.y + cam.scale);
      }
    }
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawCross(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.fillStyle = '#d64545';
  const t = r * 0.35;
  ctx.fillRect(cx - t / 2, cy - r / 2, t, r);
  ctx.fillRect(cx - r / 2, cy - t / 2, r, t);
}

/** Deterministic tree dots so they do not flicker between frames. */
function drawTrees(
  ctx: CanvasRenderingContext2D,
  seed: number,
  f: { x: number; y: number; w: number; h: number },
  cam: Camera,
  ground: { park: string; tree: string },
): void {
  const g = cam.worldToScreen(f.x, f.y);
  ctx.fillStyle = ground.park;
  ctx.fillRect(g.x, g.y, f.w * cam.scale, f.h * cam.scale);
  ctx.fillStyle = ground.tree;
  for (let y = f.y; y < f.y + f.h; y++) {
    for (let x = f.x; x < f.x + f.w; x++) {
      if (hash(seed, x, y) % 3 !== 0) continue;
      const p = cam.worldToScreen(x + 0.5, y + 0.5);
      ctx.beginPath();
      ctx.arc(p.x, p.y, cam.scale * 0.38, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
