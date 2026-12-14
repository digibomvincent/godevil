import roomData from '../data/rooms.json';
import { hourOf } from '../sim/time';
import type { Building, Resident, Room, World } from '../sim/world';
import { ACTION_ICON, BUILDING_COLOR, JOB_COLOR, darkness } from './style';

const ROOM_NAMES = roomData as Record<string, { name: string }>;

export const FLOOR_H = 74;
const ROOF = 22;
const GROUND = 16;
const GUTTER = 38;
const PERSON_W = 22;

export interface FigureMark {
  id: string;
  x: number;
  y: number;
  r: number;
}

export function sectionHeight(b: Building): number {
  return ROOF + b.floors.length * FLOOR_H + GROUND;
}

/** Top y (in canvas px) of a floor row. */
export function floorTop(b: Building, level: number): number {
  const idx = b.floors.findIndex((f) => f.level === level);
  return ROOF + (b.floors.length - 1 - idx) * FLOOR_H;
}

/**
 * Side-on cutaway of one building: floors bottom to top, rooms side by side,
 * everyone inside drawn in the room they are in.
 */
export function drawSection(
  ctx: CanvasRenderingContext2D,
  world: World,
  b: Building,
  width: number,
  selectedId: string | null,
): FigureMark[] {
  const height = sectionHeight(b);
  const dark = darkness(hourOf(world.time));
  const park = b.type === 'park';

  // Sky.
  ctx.fillStyle = mix('#a9d4f5', '#141a33', dark / 0.62);
  ctx.fillRect(0, 0, width, height);
  // Ground.
  ctx.fillStyle = park ? '#4e8a45' : '#5b5f69';
  ctx.fillRect(0, height - GROUND, width, GROUND);

  const byRoom = new Map<string, Resident[]>();
  for (const r of Object.values(world.residents)) {
    if (r.location.kind === 'building' && r.location.buildingId === b.id) {
      const list = byRoom.get(r.location.roomId) ?? [];
      list.push(r);
      byRoom.set(r.location.roomId, list);
    }
  }

  const left = park ? 8 : GUTTER;
  const right = width - 8;
  const marks: FigureMark[] = [];

  // Building shell.
  if (!park) {
    ctx.fillStyle = BUILDING_COLOR[b.type];
    ctx.fillRect(left - 4, ROOF - 6, right - left + 8, b.floors.length * FLOOR_H + 6);
  }

  for (const f of b.floors) {
    const top = floorTop(b, f.level);
    const bottom = top + FLOOR_H;
    if (!park) {
      ctx.fillStyle = '#e8e8e8';
      ctx.font = '12px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = dark > 0.3 ? '#cfd3dc' : '#2b2f38';
      ctx.fillText(`${f.level}F`, GUTTER - 8, top + FLOOR_H / 2);
    }

    const weights = f.rooms.map((room) => Math.sqrt(room.capacity));
    const total = weights.reduce((a, c) => a + c, 0);
    let x = left;
    f.rooms.forEach((room, i) => {
      const w = ((right - left) * weights[i]) / total;
      const people = byRoom.get(room.id) ?? [];
      drawRoom(ctx, room, x, top, w, FLOOR_H, people.length > 0, dark, park);
      people.forEach((r, j) => {
        const perRow = Math.max(1, Math.floor((w - 10) / PERSON_W));
        if (j >= perRow * 2) {
          if (j === perRow * 2) {
            ctx.fillStyle = '#222';
            ctx.font = '11px system-ui, sans-serif';
            ctx.textAlign = 'right';
            ctx.fillText(`+${people.length - j}`, x + w - 4, top + 14);
          }
          return;
        }
        const row = Math.floor(j / perRow);
        const px = x + 14 + (j % perRow) * PERSON_W + row * (PERSON_W / 2);
        const py = bottom - 4 - row * 20;
        marks.push(drawPerson(ctx, r, px, py, r.id === selectedId, row === 0));
      });
      x += w;
    });

    // Floor slab.
    if (!park) {
      ctx.fillStyle = '#3a3a40';
      ctx.fillRect(left - 4, bottom - 3, right - left + 8, 3);
    }
  }
  return marks;
}

function drawRoom(
  ctx: CanvasRenderingContext2D,
  room: Room,
  x: number,
  y: number,
  w: number,
  h: number,
  occupied: boolean,
  dark: number,
  park: boolean,
): void {
  if (park) {
    ctx.fillStyle = 'rgba(111,174,95,0.35)';
    ctx.fillRect(x, y, w, h);
  } else {
    const dayFill = '#f6f1e7';
    const nightFill = occupied ? '#f3d58f' : '#3b3f52';
    ctx.fillStyle = mix(dayFill, nightFill, dark / 0.62);
    ctx.fillRect(x + 2, y + 3, w - 4, h - 6);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 2.5, y + 3.5, w - 5, h - 7);
  }
  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = park || (dark > 0.3 && !occupied) ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.55)';
  ctx.fillText(ROOM_NAMES[room.purpose]?.name ?? room.purpose, x + 7, y + 7);
}

/** Small round-headed figure; (x, y) is the feet. */
function drawPerson(
  ctx: CanvasRenderingContext2D,
  r: Resident,
  x: number,
  y: number,
  selected: boolean,
  showIcon: boolean,
): FigureMark {
  const color = JOB_COLOR[r.jobId] ?? '#ccc';
  const lying = r.action?.type === 'sleep' && r.action.startedAt >= 0;
  ctx.fillStyle = color;
  ctx.strokeStyle = selected ? '#ffd84d' : 'rgba(0,0,0,0.6)';
  ctx.lineWidth = selected ? 2.5 : 1;
  let headY: number;
  if (lying) {
    ctx.fillRect(x - 8, y - 7, 15, 6);
    ctx.strokeRect(x - 8, y - 7, 15, 6);
    headY = y - 4;
    ctx.beginPath();
    ctx.arc(x - 11, headY, 4.5, 0, Math.PI * 2);
  } else {
    ctx.fillRect(x - 4.5, y - 15, 9, 14);
    ctx.strokeRect(x - 4.5, y - 15, 9, 14);
    headY = y - 21;
    ctx.beginPath();
    ctx.arc(x, headY, 5, 0, Math.PI * 2);
  }
  ctx.fillStyle = '#f1c9a5';
  ctx.fill();
  ctx.stroke();

  if (showIcon && r.action) {
    const icon = r.action.startedAt < 0 ? '🚶' : ACTION_ICON[r.action.type];
    ctx.font = '11px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(icon, x + (lying ? -6 : 0), headY - 6);
  }
  return { id: r.id, x, y: y - 12, r: 13 };
}

function mix(a: string, b: string, t: number): string {
  const k = Math.max(0, Math.min(1, t));
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (shift: number) =>
    Math.round(((pa >> shift) & 255) * (1 - k) + ((pb >> shift) & 255) * k);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}
