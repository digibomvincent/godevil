import roomData from '../data/rooms.json';
import { incidentAt, typhoonNow } from '../sim/systems/incidents';
import { apparitionAlpha, drawApparition, drawFlames, drawRain, drawSmoke, hazardTag } from './hazards';
import { contribution } from '../sim/systems/power';
import { solarHour } from '../sim/time';
import type { ActionType, Building, Resident, World } from '../sim/world';
import { type Ctx, rect, rrect, shade } from './cutaway/draw';
import { MATERIAL, drawAwning, drawRoof, drawShell, drawSky, drawSkyline, drawStreet, skyAt } from './cutaway/exterior';
import { type Pose, drawFigure, lookOf, sizeOf } from './cutaway/figure';
import { planPark } from './cutaway/park';
import { type RoomBox, type RoomPlan, type Spot, planRoom, wants } from './cutaway/rooms';
import { SIDE_COLOR, drawAura } from './fx';
import { ACTION_ICON, MOMENT_ICON, darkness, hash } from './style';

const ROOM_NAMES = roomData as Record<string, { name: string }>;

export const FLOOR_H = 100;
const SLAB = 7;
const ROOF = 84;
const STREET = 44;
const GUTTER = 30;
const SIDE = 8;
const PARK_H = 150;

export interface FigureMark {
  id: string;
  x: number;
  y: number;
  r: number;
}

export function sectionHeight(b: Building): number {
  return ROOF + (b.type === 'park' ? PARK_H : b.floors.length * FLOOR_H) + STREET;
}

/** Top y (in canvas px) of a floor row. */
export function floorTop(b: Building, level: number): number {
  const idx = b.floors.findIndex((f) => f.level === level);
  return ROOF + (b.floors.length - 1 - idx) * FLOOR_H;
}

interface Placed {
  r: Resident;
  spot: Spot;
}

/**
 * Side-on cutaway of one building: furnished rooms floor by floor, everyone inside
 * at a spot that suits what they are doing, lit according to the time of day.
 * Only rows inside [viewTop, viewBottom] (building coordinates, pad excluded) are painted.
 */
export function drawSection(
  ctx: Ctx,
  world: World,
  b: Building,
  width: number,
  selectedId: string | null,
  viewTop: number,
  viewBottom: number,
  t: number,
  /** Extra sky above the building so short buildings sit at the bottom of the panel. */
  pad = 0,
): FigureMark[] {
  const height = sectionHeight(b);
  const hour = solarHour(world.time);
  const dark = darkness(hour);
  const park = b.type === 'park';
  const fire = incidentAt(world, b.id, 'fire');
  // In a blackout every room is as dark as night and no lamp comes on (the hospital has a generator).
  const powerOut = !!incidentAt(world, b.id, 'blackout') && b.type !== 'hospital';
  const roomDark = powerOut ? Math.max(dark, 0.62) : dark;
  const x0 = park ? 0 : GUTTER;
  const x1 = park ? width : width - 8;
  const groundY = height - STREET;

  drawSky(ctx, width, height + pad, hour, dark, b.id);
  ctx.save();
  ctx.translate(0, pad);
  drawSkyline(ctx, width, ROOF + (park ? PARK_H - 40 : 20), hour, dark, b.id);

  const inside = new Map<string, Resident[]>();
  for (const r of Object.values(world.residents)) {
    if (r.location.kind === 'building' && r.location.buildingId === b.id) {
      const list = inside.get(r.location.roomId) ?? [];
      list.push(r);
      inside.set(r.location.roomId, list);
    }
  }

  const marks: FigureMark[] = [];
  const bubbles: { r: Resident; x: number; y: number }[] = [];

  if (park) {
    const room = b.floors[0].rooms[0];
    const plan = planPark(b.id, x0, x1, groundY, dark, t);
    paintRoom(ctx, world, plan, inside.get(room.id) ?? [], t, marks, bubbles);
    if (dark > 0.05) rect(ctx, 0, -pad, width, groundY + 6 + pad, `rgba(8,12,34,${dark * 0.55})`);
  } else {
    const top = ROOF;
    const topFloor = b.floors[b.floors.length - 1];
    const openTop = topFloor.rooms.every((r) => r.purpose === 'rooftop');
    const shellTop = openTop ? floorTop(b, topFloor.level) + FLOOR_H - SLAB : top;
    drawShell(ctx, b, x0, x1, shellTop, groundY);

    for (const f of b.floors) {
      const ft = floorTop(b, f.level);
      if (ft + FLOOR_H < viewTop || ft > viewBottom) continue;
      const roomTop = ft;
      const floorY = ft + FLOOR_H - SLAB;
      const inner0 = x0 + SIDE;
      const inner1 = x1 - SIDE;
      const weights = f.rooms.map((room) => Math.sqrt(room.capacity));
      const total = weights.reduce((a, c) => a + c, 0);
      let x = inner0;
      f.rooms.forEach((room, i) => {
        const w = ((inner1 - inner0) * weights[i]) / total;
        const people = inside.get(room.id) ?? [];
        const doing = new Set<ActionType>();
        let awake = false;
        for (const p of people) {
          if (p.action && p.action.startedAt >= 0) doing.add(p.action.type);
          if (!(p.action?.type === 'sleep' && p.action.startedAt >= 0)) awake = true;
        }
        const box: RoomBox = {
          x, w, top: roomTop, floor: floorY, buildingType: b.type, buildingFloors: b.floors.length,
          level: f.level, id: room.id, dark: roomDark, lit: awake && !powerOut, doing, t,
        };
        const plan = planRoom(room.purpose, box, f.level === b.floors[0].level);
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, roomTop, w, floorY - roomTop + 2);
        ctx.clip();
        if (!plan.open) paintInterior(ctx, b, box, plan, hour);
        paintRoom(ctx, world, plan, people, t, marks, bubbles);
        paintLight(ctx, box, plan);
        label(ctx, ROOM_NAMES[room.purpose]?.name ?? room.purpose, x + 5, roomTop + 4, roomDark, awake || !!plan.open);
        if (fire) {
          // Some rooms are ablaze, the rest filled with smoke.
          const ablaze = hash(room.id, 'fire') % 5 < 3;
          rect(ctx, x, roomTop, w, floorY - roomTop, ablaze ? 'rgba(60,25,10,0.35)' : 'rgba(45,42,46,0.55)');
          if (ablaze) drawFlames(ctx, x, roomTop, w, floorY - roomTop, (floorY - roomTop) * 0.45, t, room.id);
        }
        ctx.restore();
        if (i > 0 && !plan.open) rect(ctx, x - 1.5, roomTop, 3, floorY - roomTop, shade(MATERIAL[b.type].shell, -0.1));
        x += w;
      });
      // Slab edge highlight and floor number.
      rect(ctx, x0, floorY, x1 - x0, 2, shade(MATERIAL[b.type].shell, 0.25));
      floorTag(ctx, `${f.level}F`, GUTTER / 2, roomTop + FLOOR_H / 2 - 4);
    }
    drawRoof(ctx, b, x0, x1, openTop ? floorTop(b, topFloor.level) + FLOOR_H - SLAB : top, dark, t);
    drawAwning(ctx, b, x0 - 4, x1 + 4, floorTop(b, b.floors[0].level) - 2);
    const roofY = openTop ? floorTop(b, topFloor.level) + FLOOR_H - SLAB : top;
    if (fire) {
      drawSmoke(ctx, (x0 + x1) / 2, roofY - 10, (x1 - x0) * 0.6, t, b.id);
      hazardTag(ctx, '🔥 火災中・暫停開放', (x0 + x1) / 2, roofY - 36, 'rgba(190,40,20,0.92)', 13);
    } else if (powerOut) {
      hazardTag(ctx, '⚡ 停電中', (x0 + x1) / 2, roofY - 36, 'rgba(60,60,90,0.92)', 13);
    }
  }

  drawStreet(ctx, width, groundY, STREET, dark, t);
  if (typhoonNow(world)) drawRain(ctx, 0, -pad, width, height + pad, t);

  // The player appearing beside the person they came to.
  for (const a of world.apparitions) {
    if (a.where.kind !== 'building' || a.where.buildingId !== b.id) continue;
    const m = marks.find((x) => x.id === a.residentId);
    const r = world.residents[a.residentId];
    if (!m || !r || r.location.kind !== 'building' || r.location.roomId !== (a.where as { roomId: string }).roomId) continue;
    const size = FLOOR_H * 0.85;
    const side = m.x > (x0 + x1) / 2 ? -1 : 1;
    drawApparition(ctx, a.side, a.rank, m.x + side * size * 0.5, m.y + 36, size, t, apparitionAlpha(a, world.time));
  }

  // Speech/thought bubbles and the selection marker go on top of everything.
  for (const { r, x, y } of bubbles) bubble(ctx, r, x, y, r.id === selectedId, t, world.time);
  const sel = marks.find((m) => m.id === selectedId);
  if (sel) {
    const r = world.residents[sel.id];
    const bob = Math.sin(t * 4) * 2;
    ctx.fillStyle = '#ffd84d';
    ctx.beginPath();
    ctx.moveTo(sel.x - 6, sel.y - 40 + bob);
    ctx.lineTo(sel.x + 6, sel.y - 40 + bob);
    ctx.lineTo(sel.x, sel.y - 32 + bob);
    ctx.closePath();
    ctx.fill();
    nameTag(ctx, r.name, sel.x, sel.y - 46 + bob);
  }
  ctx.restore();
  for (const m of marks) m.y += pad;
  return marks;
}

function paintInterior(ctx: Ctx, b: Building, box: RoomBox, plan: RoomPlan, hour: number): void {
  const m = MATERIAL[b.type];
  const { x, w, top, floor } = box;
  const g = ctx.createLinearGradient(0, top, 0, floor);
  g.addColorStop(0, shade(m.wall, -0.06));
  g.addColorStop(1, m.wall);
  ctx.fillStyle = g;
  ctx.fillRect(x, top, w, floor - top);
  if (b.type === 'apartment' || b.type === 'restaurant') {
    rect(ctx, x, floor - 22, w, 22, shade(m.trim, -0.05));
    rect(ctx, x, floor - 23, w, 1.5, shade(m.trim, -0.25));
  }
  // Ceiling band and floor surface.
  rect(ctx, x, top, w, 3, shade(m.wall, -0.18));
  rect(ctx, x, floor - 3, w, 3, m.floor);

  if (plan.window && w > 44) {
    const ww = Math.min(30, w * 0.3);
    const wx = x + w * 0.62 - ww / 2;
    const wy = top + 14;
    const wh = 30;
    const sky = skyAt(hour);
    const sg = ctx.createLinearGradient(0, wy, 0, wy + wh);
    sg.addColorStop(0, sky.top);
    sg.addColorStop(1, sky.bottom);
    ctx.fillStyle = sg;
    ctx.fillRect(wx, wy, ww, wh);
    rect(ctx, wx, wy + wh / 2 - 0.5, ww, 1.5, '#f4f4f4');
    rect(ctx, wx + ww / 2 - 0.5, wy, 1.5, wh, '#f4f4f4');
    ctx.strokeStyle = '#f4f4f4';
    ctx.lineWidth = 2;
    ctx.strokeRect(wx, wy, ww, wh);
    if (plan.window === 'curtain') {
      const c = ['#d36b5e', '#6f97c9', '#d8a64b', '#8aa86a'][hash(box.id) % 4];
      rect(ctx, wx - 5, wy - 3, 6, wh + 8, c);
      rect(ctx, wx + ww - 1, wy - 3, 6, wh + 8, c);
      rect(ctx, wx - 7, wy - 4, ww + 14, 2, '#6b4a33');
    } else if (plan.window === 'blinds') {
      for (let y = wy + 3; y < wy + wh * 0.55; y += 3) rect(ctx, wx, y, ww, 1.4, 'rgba(235,235,235,0.9)');
    }
  }

  // Ceiling lamp.
  const lx = x + w / 2;
  rect(ctx, lx - 0.5, top + 3, 1, 6, '#555');
  ctx.fillStyle = box.lit && box.dark > 0.05 ? '#ffe3a3' : '#c9c4ba';
  ctx.beginPath();
  ctx.moveTo(lx - 5, top + 13);
  ctx.lineTo(lx + 5, top + 13);
  ctx.lineTo(lx + 3, top + 9);
  ctx.lineTo(lx - 3, top + 9);
  ctx.closePath();
  ctx.fill();
}

function paintRoom(
  ctx: Ctx,
  world: World,
  plan: RoomPlan,
  people: Resident[],
  t: number,
  marks: FigureMark[],
  bubbles: { r: Resident; x: number; y: number }[],
): void {
  plan.back(ctx);
  for (const { r, spot } of assign(plan, people)) {
    const phase = (hash(r.id) % 628) / 100;
    let x = spot.x;
    let facing = spot.facing;
    let pose: Pose = spot.pose;
    if (spot.pace) {
      const s = Math.sin(t * 0.7 + phase);
      x += s * spot.pace;
      facing = Math.cos(t * 0.7 + phase) >= 0 ? 1 : -1;
      pose = 'walk';
    }
    const spell = r.modifiers.find((m) => m.side);
    if (spell?.side) drawAura(ctx, x, spot.y - (pose === 'lie' ? 6 : 16), 26, spell.side, t + phase);
    const head = drawFigure(ctx, lookOf(r), pose, x, spot.y, facing, t, phase, sizeOf(r));
    marks.push({ id: r.id, x: head.hx, y: head.hy + 10, r: 14 });
    sparkles(ctx, head.hx, head.hy, contribution(world, r), world.player.side, t, phase);
    bubbles.push({ r, x: head.hx, y: head.hy });
  }
  plan.front(ctx);
}

/** Give each person a free spot that suits their activity (stable by id). */
function assign(plan: RoomPlan, people: Resident[]): Placed[] {
  const taken = new Set<Spot>();
  const out: Placed[] = [];
  const sorted = [...people].sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const r of sorted) {
    const activity = !r.action || r.action.startedAt < 0 ? 'transit' : r.action.type;
    let spot: Spot | undefined;
    for (const kind of wants(activity)) {
      spot = plan.spots[kind]?.find((s) => !taken.has(s));
      if (spot) break;
    }
    if (!spot) {
      const any = Object.values(plan.spots).flat().filter((s): s is Spot => !!s);
      const base = any[hash(r.id) % Math.max(1, any.length)];
      spot = base ? { ...base, x: base.x + ((hash(r.id, 'x') % 15) - 7), pose: 'stand', pace: undefined } : { x: 20, y: 0, pose: 'stand', facing: 1 };
    }
    taken.add(spot);
    out.push({ r, spot });
  }
  return out;
}

/** Night lighting: warm lamp glow where people are awake, deep blue where it is dark. */
function paintLight(ctx: Ctx, box: RoomBox, plan: RoomPlan): void {
  const { x, w, top, floor, dark } = box;
  if (dark <= 0.02) return;
  if (plan.open) {
    rect(ctx, x, top, w, floor - top, `rgba(8,12,34,${dark * 0.75})`);
    return;
  }
  if (!box.lit) {
    rect(ctx, x, top, w, floor - top, `rgba(10,14,38,${Math.min(0.78, dark * 1.2)})`);
    return;
  }
  rect(ctx, x, top, w, floor - top, `rgba(40,22,8,${dark * 0.22})`);
  const g = ctx.createRadialGradient(x + w / 2, top + 14, 3, x + w / 2, top + 30, Math.max(w, 70));
  g.addColorStop(0, `rgba(255,214,150,${0.55 * (dark / 0.62)})`);
  g.addColorStop(1, 'rgba(255,214,150,0)');
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = g;
  ctx.fillRect(x, top, w, floor - top);
  ctx.restore();
}

function label(ctx: Ctx, text: string, x: number, y: number, dark: number, bright: boolean): void {
  ctx.font = '10px system-ui, "PingFang TC", "Noto Sans TC", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = dark > 0.3 && !bright ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.35)';
  ctx.fillText(text, x, y);
}

function floorTag(ctx: Ctx, text: string, cx: number, cy: number): void {
  ctx.font = '600 10px system-ui, sans-serif';
  const w = ctx.measureText(text).width + 8;
  rrect(ctx, cx - w / 2, cy - 7, w, 14, 7, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy);
}

function nameTag(ctx: Ctx, text: string, cx: number, cy: number): void {
  ctx.font = '600 11px system-ui, "PingFang TC", "Noto Sans TC", sans-serif';
  const w = ctx.measureText(text).width + 10;
  rrect(ctx, cx - w / 2, cy - 9, w, 16, 8, '#ffd84d');
  ctx.fillStyle = '#1b1b1b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy);
}

/** Thought bubble with the current activity; sleepers get drifting z's. Shown now and then. */
function bubble(ctx: Ctx, r: Resident, x: number, y: number, selected: boolean, t: number, now: number): void {
  const a = r.action;
  if (!a) return;
  const phase = hash(r.id) % 97;
  // Something happening between people always shows, and pops a little.
  const moment = r.moment && r.moment.until > now ? r.moment : null;
  if (moment) {
    const pop = moment.kind === 'chat' ? 0 : Math.max(0, Math.sin(t * 5 + phase)) * 1.5;
    speech(ctx, MOMENT_ICON[moment.kind], x, y - 22 - pop, moment.kind === 'love' ? '#ffe3ec' : moment.kind === 'fight' ? '#ffe1dc' : 'rgba(255,255,255,0.95)');
    return;
  }
  if (a.type === 'sleep' && a.startedAt >= 0) {
    ctx.font = 'bold 9px system-ui, sans-serif';
    ctx.textAlign = 'left';
    for (let i = 0; i < 2; i++) {
      const p = (t * 0.4 + i / 2 + phase / 97) % 1;
      ctx.fillStyle = `rgba(200,220,255,${1 - p})`;
      ctx.fillText('z', x + 4 + p * 8, y - 6 - p * 14);
    }
    return;
  }
  const cycle = (t + phase) % 9;
  if (!selected && cycle > 3.2) return;
  const icon = a.startedAt < 0 ? '🚶' : ACTION_ICON[a.type];
  speech(ctx, icon, x, y - 22, 'rgba(255,255,255,0.95)');
}

function speech(ctx: Ctx, icon: string, x: number, by: number, fill: string): void {
  rrect(ctx, x - 9, by - 9, 18, 15, 7, fill);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x - 2, by + 9, 2, 0, Math.PI * 2);
  ctx.arc(x - 4, by + 13, 1.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = '10px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#000';
  ctx.fillText(icon, x, by - 1.5);
}

/** Motes rising from someone who is feeding the player's side (more when they feed more). */
function sparkles(ctx: Ctx, x: number, y: number, amount: number, side: 'god' | 'demon', t: number, phase: number): void {
  if (amount <= 0) return;
  const n = 1 + Math.round(amount * 3);
  const c = SIDE_COLOR[side];
  for (let i = 0; i < n; i++) {
    const p = (t * 0.45 + i / n + phase) % 1;
    const dx = Math.sin(p * 6 + i * 2 + phase) * 5;
    ctx.fillStyle = `${c.glow}${(1 - p) * 0.9})`;
    ctx.beginPath();
    ctx.arc(x + dx, y - 8 - p * 26, side === 'god' ? 1.6 : 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
}
