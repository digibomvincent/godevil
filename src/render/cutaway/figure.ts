import type { Resident } from '../../sim/world';
import { JOB_COLOR, hash } from '../style';
import { type Ctx, circle, rect, rrect, shade } from './draw';

export type Pose = 'stand' | 'walk' | 'sit' | 'lie' | 'cook' | 'type';

const SKIN = ['#f5d6b8', '#eebf96', '#d49a6a', '#a8714a', '#7a4d32'];
const HAIR = ['#231c1a', '#3a2a22', '#5b3a26', '#8a5a33', '#b9874f', '#2d2d38'];
const PANTS = ['#2f3542', '#3d4a5c', '#4a3b33', '#2a3a33', '#56505a'];

export interface Look {
  skin: string;
  hair: string;
  shirt: string;
  pants: string;
  longHair: boolean;
}

/** Drawing scale by age: toddlers are half size, teenagers nearly grown. */
export function sizeOf(r: Resident): number {
  return r.age >= 16 ? 1 : 0.5 + (r.age / 16) * 0.45;
}

export function lookOf(r: Resident): Look {
  const h = hash(r.id, 'look');
  return {
    skin: SKIN[h % SKIN.length],
    hair: r.age >= 62 ? (h & 1 ? '#c9c6c0' : '#9b9893') : HAIR[(h >>> 4) % HAIR.length],
    shirt: JOB_COLOR[r.jobId] ?? '#999',
    pants: PANTS[(h >>> 8) % PANTS.length],
    longHair: ((h >>> 12) & 3) === 0,
  };
}

/** Body heights (px) used to line people up with furniture. */
export const SEAT_H = 13;
export const HEAD_R = 6;

/**
 * Draw a person in profile. (x, y) is the point on the floor (or bed/seat surface for
 * lying) under them; facing 1 = right. `t` is a running animation clock in seconds.
 * Returns the head centre (for bubbles and hit-testing).
 */
export function drawFigure(
  ctx: Ctx,
  look: Look,
  pose: Pose,
  x: number,
  y: number,
  facing: 1 | -1,
  t: number,
  phase: number,
  /** Size: 1 for adults; children are drawn smaller. */
  size = 1,
): { hx: number; hy: number } {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(facing * size, size);
  let head: { x: number; y: number };
  switch (pose) {
    case 'lie':
      head = lying(ctx, look, t, phase);
      break;
    case 'sit':
    case 'type':
      head = sitting(ctx, look, pose === 'type' ? t : 0, phase);
      break;
    default:
      head = standing(ctx, look, pose, t, phase);
  }
  ctx.restore();
  return { hx: x + head.x * facing * size, hy: y + head.y * size };
}

function standing(ctx: Ctx, look: Look, pose: Pose, t: number, phase: number): { x: number; y: number } {
  const walking = pose === 'walk';
  const swing = walking ? Math.sin(t * 9 + phase) * 4 : 0;
  const bob = walking ? Math.abs(Math.sin(t * 9 + phase)) * 1 : Math.sin(t * 1.6 + phase) * 0.4;
  // Legs.
  leg(ctx, -2 - swing / 2, 0, swing, look.pants);
  leg(ctx, 1 + swing / 2, 0, -swing, shade(look.pants, -0.15));
  // Torso.
  const top = -26 - bob;
  rrect(ctx, -5.5, top, 11, 15, 3, look.shirt);
  rect(ctx, -5.5, top + 12, 11, 3, shade(look.shirt, -0.12));
  // Arm.
  const armSwing = walking ? -swing * 0.8 : pose === 'cook' ? 6 + Math.sin(t * 6 + phase) * 2 : 0;
  arm(ctx, 0, top + 3, armSwing, look);
  return headAt(ctx, look, 0.5, top - 5.5);
}

function sitting(ctx: Ctx, look: Look, typing: number, phase: number): { x: number; y: number } {
  const seat = -SEAT_H;
  // Thigh forward, shin down.
  rect(ctx, -3, seat - 3, 11, 5, look.pants);
  rect(ctx, 5, seat - 1, 4, SEAT_H + 1, shade(look.pants, -0.1));
  rect(ctx, 5, -2, 6, 2, '#2b2b30');
  const top = seat - 15;
  rrect(ctx, -5, top, 10, 15, 3, look.shirt);
  const reach = typing ? 8 + Math.sin(typing * 14 + phase) * 1.2 : 5;
  arm(ctx, 0, top + 3, 0, look, reach);
  return headAt(ctx, look, 0.5, top - 5.5);
}

function lying(ctx: Ctx, look: Look, t: number, phase: number): { x: number; y: number } {
  const breathe = Math.sin(t * 1.3 + phase) * 0.6;
  // Body along the bed (head at -x end); a blanket usually covers most of it.
  rect(ctx, -9, -6 - breathe, 26, 6, look.shirt);
  rect(ctx, 12, -5, 7, 5, look.pants);
  circle(ctx, -14, -5, HEAD_R - 0.5, look.skin);
  ctx.fillStyle = look.hair;
  ctx.beginPath();
  ctx.arc(-14, -5, HEAD_R - 0.5, Math.PI * 0.55, Math.PI * 1.45);
  ctx.fill();
  return { x: -14, y: -5 };
}

function leg(ctx: Ctx, x: number, _y: number, swing: number, color: string): void {
  ctx.save();
  ctx.translate(x + 1.5, -12);
  ctx.rotate((swing * Math.PI) / 60);
  rect(ctx, -1.8, 0, 3.6, 12, color);
  rect(ctx, -1.8, 10.5, 5, 2, '#24242a');
  ctx.restore();
}

function arm(ctx: Ctx, x: number, y: number, swing: number, look: Look, reach = 0): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(reach ? -Math.PI / 2.6 : (swing * Math.PI) / 50);
  rrect(ctx, -1.7, 0, 3.4, reach ? 6 + reach * 0.6 : 11, 1.5, shade(look.shirt, -0.18));
  circle(ctx, 0, reach ? 6 + reach * 0.6 : 11, 1.8, look.skin);
  ctx.restore();
}

function headAt(ctx: Ctx, look: Look, x: number, y: number): { x: number; y: number } {
  circle(ctx, x, y, HEAD_R, look.skin);
  // Hair: cap over the top and back.
  ctx.fillStyle = look.hair;
  ctx.beginPath();
  ctx.arc(x, y, HEAD_R + 0.4, Math.PI * 0.95, Math.PI * 2.05);
  ctx.fill();
  rect(ctx, x - HEAD_R - 0.4, y - 1, 3, look.longHair ? 9 : 4, look.hair);
  // Eye.
  circle(ctx, x + 3, y, 0.9, '#2a2020');
  return { x, y };
}
