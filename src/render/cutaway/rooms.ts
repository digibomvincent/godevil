import type { ActionType, BuildingType } from '../../sim/world';
import { hash } from '../style';
import { type Ctx, circle, line, rect, rrect, shade } from './draw';
import { HEAD_R, type Pose } from './figure';

/** What a person in a room is looking for a place to do. */
export type SpotKind = 'sleep' | 'eat' | 'work' | 'relax' | 'social' | 'browse' | 'walk' | 'sit' | 'stand' | 'gym';

export interface Spot {
  x: number;
  y: number;
  pose: Pose;
  facing: 1 | -1;
  /** Walkers pace this many px left/right. */
  pace?: number;
}

export interface RoomBox {
  x: number;
  w: number;
  /** Ceiling and floor surface y. */
  top: number;
  floor: number;
  buildingType: BuildingType;
  buildingFloors: number;
  level: number;
  id: string;
  /** 0 day … ~0.62 night. */
  dark: number;
  lit: boolean;
  /** Activities happening in the room right now. */
  doing: Set<ActionType>;
  /** Animation clock in seconds. */
  t: number;
}

export interface RoomPlan {
  spots: Partial<Record<SpotKind, Spot[]>>;
  back(ctx: Ctx): void;
  front(ctx: Ctx): void;
  /** Open-air (rooftop): no back wall or ceiling light. */
  open?: boolean;
  /** Back-wall window style, if any. */
  window?: 'curtain' | 'blinds' | 'plain' | 'shop' | null;
}

const WOOD = '#8a5a3a';
const WOOD_DARK = '#5e3c27';
const METAL = '#9aa2ab';
const WHITE = '#f4f2ee';

type Draw = (ctx: Ctx) => void;

/** Lays furniture out left to right inside a room, skipping pieces that do not fit. */
class Layout {
  private cursor: number;
  readonly back: Draw[] = [];
  readonly front: Draw[] = [];
  readonly spots: Partial<Record<SpotKind, Spot[]>> = {};

  constructor(readonly box: RoomBox, pad = 5) {
    this.cursor = box.x + pad;
  }

  get right(): number {
    return this.box.x + this.box.w - 5;
  }

  get left(): number {
    return this.cursor;
  }

  /** Reserve `w` px; returns the left x, or null if it does not fit. */
  take(w: number): number | null {
    if (this.cursor + w > this.right) return null;
    const x = this.cursor;
    this.cursor += w;
    return x;
  }

  spot(kind: SpotKind, s: Spot): void {
    (this.spots[kind] ??= []).push(s);
  }

  /** Standing room across whatever is left, plus a few general spots. */
  fillStanding(kinds: SpotKind[] = ['stand', 'walk', 'social']): void {
    const { box } = this;
    const from = this.cursor + 8;
    const to = this.right - 8;
    const xs = from < to ? spread(from, to, 3) : spread(box.x + 14, box.x + box.w - 14, 3);
    xs.forEach((x, i) => {
      for (const k of kinds) {
        this.spot(k, { x: x + (k === 'social' ? (i % 2 ? -3 : 3) : 0), y: box.floor, pose: k === 'walk' ? 'walk' : 'stand', facing: i % 2 ? -1 : 1, pace: k === 'walk' ? 10 : undefined });
      }
    });
  }

  plan(extra: Partial<RoomPlan> = {}): RoomPlan {
    return {
      spots: this.spots,
      back: (ctx) => this.back.forEach((d) => d(ctx)),
      front: (ctx) => this.front.forEach((d) => d(ctx)),
      window: 'plain',
      ...extra,
    };
  }
}

function spread(from: number, to: number, n: number): number[] {
  if (n === 1) return [(from + to) / 2];
  return Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));
}

// ---------------------------------------------------------------- furniture

function plant(ctx: Ctx, x: number, fy: number, seed: number): void {
  rrect(ctx, x - 5, fy - 10, 10, 10, 2, '#b8693e');
  const g = ['#3f8a4a', '#4f9a54', '#367a40'];
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i - 2) * 0.45;
    circle(ctx, x + Math.cos(a) * 6, fy - 14 + Math.sin(a) * 7, 4.5, g[(seed + i) % 3]);
  }
}

function chair(ctx: Ctx, x: number, fy: number, facing: 1 | -1, color = WOOD): void {
  // Seat centred on x; backrest behind the sitter.
  rect(ctx, x - 6, fy - 14, 12, 3, color);
  rect(ctx, x - 5, fy - 11, 2, 11, shade(color, -0.25));
  rect(ctx, x + 3, fy - 11, 2, 11, shade(color, -0.25));
  rect(ctx, facing === 1 ? x - 7 : x + 5, fy - 30, 2.5, 17, shade(color, -0.1));
}

function tableTop(ctx: Ctx, x: number, fy: number, w: number, color = WOOD, h = 18): void {
  rect(ctx, x, fy - h, w, 3, color);
  rect(ctx, x + 2, fy - h + 3, 2.5, h - 3, shade(color, -0.3));
  rect(ctx, x + w - 4.5, fy - h + 3, 2.5, h - 3, shade(color, -0.3));
}

function monitor(ctx: Ctx, x: number, fy: number, on: boolean, t: number): void {
  rect(ctx, x + 3, fy - 21, 2, 3, '#333');
  rect(ctx, x - 2, fy - 34, 12, 13, '#2a2d33');
  const glow = on ? `hsl(${200 + Math.sin(t * 0.7 + x) * 20}, 70%, ${62 + Math.sin(t * 3 + x) * 4}%)` : '#3a4048';
  rect(ctx, x - 1, fy - 33, 10, 10, glow);
}

function bedBack(ctx: Ctx, x: number, fy: number, w: number, frame: string): void {
  rect(ctx, x, fy - 30, 4, 30, frame); // headboard
  rect(ctx, x, fy - 12, w, 6, frame);
  rect(ctx, x + 2, fy - 6, 3, 6, shade(frame, -0.3));
  rect(ctx, x + w - 5, fy - 6, 3, 6, shade(frame, -0.3));
  rect(ctx, x + 3, fy - 17, w - 4, 6, WHITE);
  rrect(ctx, x + 5, fy - 22, 13, 6, 3, '#ffffff');
}

function blanket(ctx: Ctx, x: number, fy: number, w: number, color: string, occupied: boolean): void {
  const top = occupied ? fy - 24 : fy - 19;
  rrect(ctx, x + 17, top, w - 18, fy - 11 - top, 3, color);
  rect(ctx, x + 17, top, 4, fy - 11 - top, shade(color, 0.25));
}

// ---------------------------------------------------------------- rooms

function unit(L: Layout): RoomPlan {
  const { box } = L;
  const fy = box.floor;
  const seed = hash(box.id);
  const blanketColor = ['#6c8ebf', '#c8645a', '#7aa36a', '#b28acb', '#d6a24a'][seed % 5];
  const sleeping = box.doing.has('sleep');

  const bx = L.take(46);
  if (bx !== null) {
    L.back.push((c) => bedBack(c, bx, fy, 44, WOOD_DARK));
    L.front.push((c) => blanket(c, bx, fy, 44, blanketColor, sleeping));
    L.spot('sleep', { x: bx + 25, y: fy - 16, pose: 'lie', facing: 1 });
    L.spot('sleep', { x: bx + 28, y: fy - 20, pose: 'lie', facing: 1 });
    L.spot('sit', { x: bx + 36, y: fy - 4, pose: 'sit', facing: 1 });
  }
  const tx = L.take(42);
  if (tx !== null) {
    const eating = box.doing.has('eat');
    L.back.push((c) => {
      chair(c, tx + 6, fy, 1);
      chair(c, tx + 36, fy, -1);
    });
    L.front.push((c) => {
      tableTop(c, tx + 11, fy, 20, '#a8744c', 17);
      if (eating) {
        rrect(c, tx + 14, fy - 20, 6, 2.5, 1, '#fff');
        rrect(c, tx + 22, fy - 21, 5, 3.5, 1, '#e8d3a8');
      }
    });
    L.spot('eat', { x: tx + 6, y: fy, pose: 'sit', facing: 1 });
    L.spot('eat', { x: tx + 36, y: fy, pose: 'sit', facing: -1 });
    L.spot('work', { x: tx + 6, y: fy, pose: 'type', facing: 1 });
    L.spot('relax', { x: tx + 36, y: fy, pose: 'sit', facing: -1 });
    L.spot('sleep', { x: tx + 22, y: fy - 1, pose: 'lie', facing: 1 });
  }
  const sx = L.take(56);
  if (sx !== null) {
    const watching = box.doing.has('relax');
    L.back.push((c) => {
      rrect(c, sx, fy - 26, 6, 26, 2, '#7b5ea7');
      rrect(c, sx + 2, fy - 14, 32, 9, 3, '#8d70b8');
      rrect(c, sx + 30, fy - 19, 6, 19, 2, '#7b5ea7');
      rect(c, sx + 42, fy - 12, 14, 12, WOOD_DARK);
      rect(c, sx + 45, fy - 34, 3, 22, '#222');
      rect(c, sx + 44, fy - 36, 5, 2, '#222');
      rect(c, sx + 47, fy - 33, 2, 18, watching ? `hsl(${(box.t * 40) % 360},60%,70%)` : '#333');
    });
    L.spot('relax', { x: sx + 12, y: fy, pose: 'sit', facing: 1 });
    L.spot('relax', { x: sx + 26, y: fy, pose: 'sit', facing: 1 });
  }
  const dx = L.take(40);
  if (dx !== null) {
    const on = box.doing.has('work');
    L.back.push((c) => chair(c, dx + 8, fy, 1, '#555c66'));
    L.front.push((c) => {
      tableTop(c, dx + 16, fy, 22, WOOD, 19);
      monitor(c, dx + 24, fy, on, box.t);
    });
    L.spot('work', { x: dx + 8, y: fy, pose: 'type', facing: 1 });
  }
  if (L.take(16) !== null) L.back.push((c) => plant(c, L.right - 8, fy, seed));
  L.fillStanding();
  return L.plan({ window: 'curtain' });
}

function office(L: Layout, police = false): RoomPlan {
  const { box } = L;
  const fy = box.floor;
  let n = 0;
  for (let dx = L.take(40); dx !== null; dx = L.take(40)) {
    const x = dx;
    const on = box.lit && (box.dark < 0.2 || box.doing.has('work'));
    L.back.push((c) => chair(c, x + 8, fy, 1, '#3d4450'));
    L.front.push((c) => {
      tableTop(c, x + 16, fy, 22, police ? '#6d6a63' : '#c9ccd1', 19);
      monitor(c, x + 24, fy, on, box.t + n);
      rect(c, x + 33, fy - 23, 4, 4, '#e8e4da');
    });
    L.spot('work', { x: x + 8, y: fy, pose: 'type', facing: 1 });
    n++;
  }
  if (police) {
    L.back.push((c) => {
      rect(c, box.x + box.w - 14, box.floor - 40, 9, 40, '#6f7680');
      for (let i = 0; i < 3; i++) rect(c, box.x + box.w - 13, box.floor - 37 + i * 13, 7, 1, '#4c525a');
    });
  } else {
    L.back.push((c) => plant(c, box.x + box.w - 10, fy, hash(box.id)));
  }
  L.fillStanding();
  return L.plan({ window: 'blinds' });
}

function meeting(L: Layout): RoomPlan {
  const { box } = L;
  const fy = box.floor;
  const left = box.x + 16;
  const right = box.x + box.w - 16;
  const span = right - left;
  L.back.push((c) => {
    rect(c, box.x + box.w / 2 - 22, box.top + 14, 44, 26, '#fbfbfb');
    rect(c, box.x + box.w / 2 - 22, box.top + 14, 44, 26, 'rgba(0,0,0,0)');
    line(c, box.x + box.w / 2 - 16, box.top + 22, box.x + box.w / 2 + 8, box.top + 22, '#4a7bd0', 1.5);
    line(c, box.x + box.w / 2 - 16, box.top + 29, box.x + box.w / 2 + 14, box.top + 29, '#d0564a', 1.5);
    chair(c, left, fy, 1, '#3d4450');
    chair(c, right, fy, -1, '#3d4450');
    if (span > 70) {
      chair(c, left + 20, fy, 1, '#3d4450');
      chair(c, right - 20, fy, -1, '#3d4450');
    }
  });
  L.front.push((c) => tableTop(c, left + 6, fy, span - 12, '#d8d2c6', 17));
  L.spot('work', { x: left, y: fy, pose: 'sit', facing: 1 });
  L.spot('work', { x: right, y: fy, pose: 'sit', facing: -1 });
  if (span > 70) {
    L.spot('work', { x: left + 20, y: fy, pose: 'sit', facing: 1 });
    L.spot('work', { x: right - 20, y: fy, pose: 'sit', facing: -1 });
  }
  L.fillStanding();
  return L.plan({ window: null });
}

function pantry(L: Layout): RoomPlan {
  const { box } = L;
  const fy = box.floor;
  const x = box.x + 6;
  L.back.push((c) => {
    rect(c, x, fy - 20, Math.min(46, box.w - 26), 20, '#b9bec6');
    rect(c, x, fy - 21, Math.min(46, box.w - 26), 2, '#7e8590');
    rect(c, x + 6, fy - 33, 10, 12, '#2f3237');
    circle(c, x + 11, fy - 28, 1.5, box.lit ? '#ff5544' : '#552222');
    rect(c, x + 20, fy - 25, 5, 4, WHITE);
    rect(c, box.x + box.w - 18, fy - 46, 14, 46, '#e9ecef');
    rect(c, box.x + box.w - 18, fy - 30, 14, 1, '#b5bac0');
  });
  L.take(Math.min(52, box.w - 26));
  L.fillStanding(['eat', 'social', 'stand', 'walk']);
  return L.plan({ window: null });
}

function lobby(L: Layout, groundFloor: boolean): RoomPlan {
  const { box } = L;
  const fy = box.floor;
  const apartment = box.buildingType === 'apartment';
  if (groundFloor) {
    L.back.push((c) => {
      const dx = box.x + box.w - 34;
      rect(c, dx, fy - 46, 28, 46, '#3b4652');
      rect(c, dx + 2, fy - 44, 11, 44, 'rgba(180,220,240,0.55)');
      rect(c, dx + 15, fy - 44, 11, 44, 'rgba(180,220,240,0.55)');
    });
  }
  const cx = L.take(apartment ? 30 : 38);
  if (cx !== null) {
    if (apartment) {
      L.back.push((c) => {
        rect(c, cx + 2, fy - 44, 24, 22, '#b8a58a');
        for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) rect(c, cx + 4 + i * 7.5, fy - 42 + j * 10, 6, 8, '#d8c7a8');
      });
    } else {
      L.front.push((c) => {
        rect(c, cx, fy - 22, 34, 22, '#4a5160');
        rect(c, cx - 2, fy - 24, 38, 3, '#d9d9d9');
      });
      L.spot('work', { x: cx + 14, y: fy, pose: 'stand', facing: 1 });
    }
  }
  L.back.push((c) => plant(c, box.x + 12 + (cx === null ? 0 : apartment ? 30 : 38), fy, hash(box.id)));
  L.take(20);
  L.fillStanding(['walk', 'stand', 'social']);
  return L.plan({ window: null });
}

function stairwell(L: Layout): RoomPlan {
  const { box } = L;
  const fy = box.floor;
  const hasLift = box.buildingFloors >= 6;
  const liftW = hasLift ? 26 : 0;
  const sx = box.x + 6 + liftW;
  const sw = box.w - 12 - liftW;
  const rise = fy - box.top;
  if (hasLift) {
    L.back.push((c) => {
      const lx = box.x + 5;
      rect(c, lx, fy - 46, 24, 46, '#8a9099');
      rect(c, lx + 2, fy - 44, 9.5, 44, '#c3c8cf');
      rect(c, lx + 12.5, fy - 44, 9.5, 44, '#b7bcc4');
      rect(c, lx + 7, fy - 54, 10, 6, '#1d1f24');
      c.fillStyle = '#ffb347';
      c.font = '6px monospace';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(String(box.level), lx + 12, fy - 51);
    });
    L.spot('walk', { x: box.x + 20, y: fy, pose: 'stand', facing: -1 });
  }
  if (sw > 20) {
    L.back.push((c) => {
      const steps = 10;
      c.fillStyle = '#b9b2a6';
      c.beginPath();
      c.moveTo(sx, fy);
      for (let i = 0; i < steps; i++) {
        const x0 = sx + (sw * i) / steps;
        const x1 = sx + (sw * (i + 1)) / steps;
        const y = fy - (rise * (i + 1)) / steps;
        c.lineTo(x0, y);
        c.lineTo(x1, y);
      }
      c.lineTo(sx + sw, fy);
      c.closePath();
      c.fill();
      line(c, sx, fy - 16, sx + sw, fy - rise - 16, '#6e6e6e', 1.5);
    });
    for (const f of [0.3, 0.62]) {
      L.spot('walk', { x: sx + sw * f, y: fy - rise * f - 2, pose: 'walk', facing: 1 });
    }
  }
  L.fillStanding(['walk', 'stand']);
  return L.plan({ window: null });
}

function rooftop(L: Layout): RoomPlan {
  const { box } = L;
  const fy = box.floor;
  const seed = hash(box.id);
  L.back.push((c) => {
    // Water tank on legs.
    const tx = box.x + 10;
    rect(c, tx + 2, fy - 14, 2, 14, '#5a5a5a');
    rect(c, tx + 22, fy - 14, 2, 14, '#5a5a5a');
    rrect(c, tx, fy - 40, 26, 26, 4, '#9fb3c2');
    rect(c, tx, fy - 32, 26, 2, '#8399a8');
    // Laundry line.
    const lx0 = box.x + 50;
    const lx1 = Math.min(box.x + box.w - 30, lx0 + 70);
    if (lx1 - lx0 > 30) {
      rect(c, lx0, fy - 42, 2, 42, '#777');
      rect(c, lx1, fy - 42, 2, 42, '#777');
      line(c, lx0, fy - 40, lx1, fy - 40, '#ddd', 1);
      const cols = ['#e57373', '#64b5f6', '#fff176', '#81c784'];
      for (let i = 0; i < 3; i++) {
        const sway = Math.sin(box.t * 2 + i) * 1.5;
        rect(c, lx0 + 8 + i * 18 + sway, fy - 39, 10, 13, cols[(seed + i) % 4]);
      }
    }
    plant(c, box.x + box.w - 12, fy, seed);
  });
  L.front.push((c) => {
    rect(c, box.x, fy - 18, box.w, 2, '#7c8187');
    for (let x = box.x + 4; x < box.x + box.w; x += 9) rect(c, x, fy - 18, 1.5, 18, '#7c8187');
  });
  L.take(40);
  L.fillStanding(['social', 'stand', 'walk', 'sit']);
  return L.plan({ open: true, window: null });
}

function salesfloor(L: Layout): RoomPlan {
  const { box } = L;
  const fy = box.floor;
  const regW = 32;
  const shelfEnd = box.x + box.w - regW - 8;
  let i = 0;
  for (let x = box.x + 6; x + 24 <= shelfEnd; x += 28, i++) {
    const sx = x;
    const k = i;
    L.back.push((c) => {
      rect(c, sx, fy - 48, 24, 48, '#e0dbd2');
      for (let row = 0; row < 4; row++) {
        const y = fy - 46 + row * 12;
        rect(c, sx, y + 9, 24, 2, '#a99f90');
        for (let j = 0; j < 4; j++) {
          const h = 4 + ((hash(box.id, k, row, j) >>> 3) % 4);
          rect(c, sx + 2 + j * 5.5, y + 9 - h, 4.5, h, ['#e85d4a', '#4aa3e8', '#f2c14e', '#5fbf6a', '#b779d9'][(hash(box.id, k, row, j)) % 5]);
        }
      }
    });
    L.spot('browse', { x: sx + 12, y: fy, pose: 'stand', facing: k % 2 ? -1 : 1 });
  }
  const rx = box.x + box.w - regW - 4;
  L.front.push((c) => {
    rect(c, rx, fy - 20, regW, 20, '#5f6b7a');
    rect(c, rx - 2, fy - 22, regW + 4, 3, '#cfd3d8');
    rect(c, rx + 4, fy - 30, 12, 8, '#2d3036');
    rect(c, rx + 5, fy - 29, 10, 4, box.lit ? '#7fe3a0' : '#335');
  });
  L.spot('work', { x: rx + 22, y: fy, pose: 'stand', facing: -1 });
  L.take(box.w - 10);
  L.fillStanding(['browse', 'stand', 'walk']);
  return L.plan({ window: 'shop' });
}

function storage(L: Layout): RoomPlan {
  const { box } = L;
  const fy = box.floor;
  L.back.push((c) => {
    for (let i = 0; i < 4; i++) {
      const x = box.x + 6 + (i % 2) * 18 + Math.floor(i / 2) * 2;
      const y = fy - 14 - Math.floor(i / 2) * 14;
      rect(c, x, y, 16, 14, '#c49a64');
      rect(c, x, y + 5, 16, 2, '#a67c47');
    }
  });
  L.take(40);
  L.fillStanding(['work', 'stand', 'walk']);
  return L.plan({ window: null });
}

function dining(L: Layout): RoomPlan {
  const { box } = L;
  const fy = box.floor;
  for (let tx = L.take(46); tx !== null; tx = L.take(46)) {
    const x = tx;
    const busy = box.doing.has('eat') || box.doing.has('socialize');
    L.back.push((c) => {
      chair(c, x + 7, fy, 1, '#7a3e2e');
      chair(c, x + 39, fy, -1, '#7a3e2e');
    });
    L.front.push((c) => {
      tableTop(c, x + 12, fy, 22, '#f0e6d8', 17);
      rect(c, x + 12, fy - 17, 22, 6, '#f7efe4');
      if (busy) {
        rrect(c, x + 15, fy - 21, 7, 3, 1.5, '#fff');
        circle(c, x + 27, fy - 21, 2, '#e8a33d');
      }
      circle(c, x + 23, fy - 22, 1.3, '#ffcf6a');
    });
    for (const kind of ['eat', 'social'] as const) {
      L.spot(kind, { x: x + 7, y: fy, pose: 'sit', facing: 1 });
      L.spot(kind, { x: x + 39, y: fy, pose: 'sit', facing: -1 });
    }
  }
  L.fillStanding(['stand', 'walk', 'social', 'eat']);
  return L.plan({ window: 'plain' });
}

function kitchen(L: Layout): RoomPlan {
  const { box } = L;
  const fy = box.floor;
  const x = box.x + 6;
  const cooking = box.doing.has('work');
  L.back.push((c) => {
    rect(c, x, fy - 20, 30, 20, '#c7ccd2');
    rect(c, x, fy - 22, 30, 3, '#5c6168');
    rect(c, x + 4, fy - 27, 10, 5, '#3c3f44');
    rect(c, x + 2, box.top + 8, 26, 10, '#9aa0a7');
    if (cooking) {
      for (let i = 0; i < 3; i++) {
        const p = (box.t * 0.8 + i / 3) % 1;
        c.fillStyle = `rgba(255,255,255,${0.5 * (1 - p)})`;
        c.beginPath();
        c.arc(x + 9 + Math.sin(p * 6 + i) * 2, fy - 30 - p * 18, 2 + p * 3, 0, Math.PI * 2);
        c.fill();
      }
      circle(c, x + 9, fy - 22, 2, '#ff8a3d');
    }
    rect(c, box.x + box.w - 18, fy - 46, 14, 46, '#e3e6ea');
    rect(c, box.x + box.w - 16, fy - 30, 2, 8, '#999');
  });
  L.take(34);
  L.spot('work', { x: x + 36, y: fy, pose: 'cook', facing: -1 });
  L.spot('work', { x: x + 52, y: fy, pose: 'cook', facing: -1 });
  L.fillStanding(['work', 'stand']);
  return L.plan({ window: null });
}

function hospitalBed(L: Layout, x: number): void {
  const { box } = L;
  const fy = box.floor;
  L.back.push((c) => {
    bedBack(c, x, fy, 42, METAL);
    rect(c, x + 46, fy - 52, 1.5, 52, '#9a9a9a');
    rrect(c, x + 43, fy - 52, 8, 11, 2, 'rgba(200,230,255,0.85)');
  });
  L.front.push((c) => {
    blanket(c, x, fy, 42, '#a9d3e8', false);
    rect(c, x + 20, fy - 22, 22, 1.5, METAL);
  });
  L.spot('sleep', { x: x + 25, y: fy - 16, pose: 'lie', facing: 1 });
  L.spot('work', { x: x + 50, y: fy, pose: 'stand', facing: -1 });
}

function ward(L: Layout): RoomPlan {
  for (let x = L.take(56); x !== null; x = L.take(56)) hospitalBed(L, x);
  L.fillStanding(['work', 'stand', 'walk']);
  return L.plan({ window: 'blinds' });
}

function emergency(L: Layout): RoomPlan {
  const { box } = L;
  const fy = box.floor;
  const cx = L.take(40);
  if (cx !== null) {
    L.back.push((c) => {
      rect(c, cx + 4, box.top + 12, 30, 10, '#d64545');
      c.fillStyle = '#fff';
      c.font = 'bold 7px system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('急診', cx + 19, box.top + 17.5);
    });
    L.front.push((c) => {
      rect(c, cx, fy - 22, 36, 22, '#e6ecef');
      rect(c, cx - 2, fy - 24, 40, 3, '#9bb7c4');
    });
    L.spot('work', { x: cx + 16, y: fy, pose: 'stand', facing: 1 });
  }
  const gx = L.take(56);
  if (gx !== null) hospitalBed(L, gx);
  for (let x = L.take(16); x !== null; x = L.take(16)) {
    const sx = x;
    L.back.push((c) => chair(c, sx + 8, fy, -1, '#4d7fa3'));
    L.spot('sit', { x: sx + 8, y: fy, pose: 'sit', facing: -1 });
  }
  L.fillStanding(['work', 'stand', 'walk']);
  return L.plan({ window: null });
}

function cell(L: Layout): RoomPlan {
  const { box } = L;
  const fy = box.floor;
  L.back.push((c) => rect(c, box.x + 8, fy - 14, box.w - 16, 5, '#7c7c7c'));
  L.front.push((c) => {
    for (let x = box.x + 3; x < box.x + box.w - 2; x += 7) rect(c, x, box.top + 2, 2, fy - box.top - 2, '#3b3e45');
    rect(c, box.x, box.top + 20, box.w, 2, '#3b3e45');
  });
  L.spot('sit', { x: box.x + 20, y: fy, pose: 'sit', facing: 1 });
  L.spot('sit', { x: box.x + 42, y: fy, pose: 'sit', facing: -1 });
  L.fillStanding(['stand', 'work']);
  return L.plan({ window: null });
}

function classroom(L: Layout): RoomPlan {
  const { box } = L;
  const fy = box.floor;
  // Blackboard and the teacher's spot at the front.
  const bx = box.x + 8;
  L.back.push((c) => {
    rect(c, bx, box.top + 12, 46, 28, '#6b4a2e');
    rect(c, bx + 2, box.top + 14, 42, 24, '#2f5a46');
    line(c, bx + 7, box.top + 21, bx + 30, box.top + 21, 'rgba(255,255,255,0.75)', 1);
    line(c, bx + 7, box.top + 27, bx + 24, box.top + 27, 'rgba(255,255,255,0.6)', 1);
    line(c, bx + 7, box.top + 33, bx + 34, box.top + 33, 'rgba(255,255,255,0.5)', 1);
    // Clock.
    circle(c, box.x + box.w - 16, box.top + 18, 6, '#fff');
    line(c, box.x + box.w - 16, box.top + 18, box.x + box.w - 16, box.top + 14, '#333', 1);
    line(c, box.x + box.w - 16, box.top + 18, box.x + box.w - 13, box.top + 19, '#333', 1);
  });
  L.take(54);
  L.spot('work', { x: bx + 30, y: fy, pose: 'stand', facing: 1 });
  for (let x = L.take(30); x !== null; x = L.take(30)) {
    const dx = x;
    L.back.push((c) => chair(c, dx + 18, fy, -1, '#4f7cae'));
    L.front.push((c) => {
      tableTop(c, dx + 2, fy, 14, '#c8a878', 16);
      rect(c, dx + 4, fy - 18, 8, 2, '#f4f2ee');
    });
    L.spot('work', { x: dx + 18, y: fy, pose: 'sit', facing: -1 });
  }
  L.fillStanding();
  return L.plan({ window: 'plain' });
}

function gymfloor(L: Layout): RoomPlan {
  const { box } = L;
  const fy = box.floor;
  // Treadmills, then a weight bench, then free floor.
  for (let i = 0; i < 2; i++) {
    const x = L.take(36);
    if (x === null) break;
    const tx = x;
    L.back.push((c) => {
      rect(c, tx + 26, fy - 34, 3, 30, '#55606c');
      rect(c, tx + 22, fy - 36, 10, 6, '#2c333b');
      rect(c, tx + 23, fy - 35, 8, 3, box.lit ? '#7fd6ff' : '#335');
    });
    L.front.push((c) => {
      rrect(c, tx + 2, fy - 6, 30, 6, 3, '#2c333b');
      rect(c, tx + 4, fy - 5, 26, 2, '#4a525c');
    });
    L.spot('gym', { x: tx + 16, y: fy - 4, pose: 'walk', facing: 1 });
  }
  const wx = L.take(44);
  if (wx !== null) {
    L.back.push((c) => {
      rect(c, wx + 4, fy - 12, 26, 5, '#3a3f46');
      rect(c, wx + 8, fy - 7, 3, 7, '#555');
      rect(c, wx + 24, fy - 7, 3, 7, '#555');
      // Rack of dumbbells.
      for (let k = 0; k < 4; k++) rrect(c, wx + 32, fy - 34 + k * 8, 10, 5, 2, '#25292e');
    });
    L.spot('gym', { x: wx + 16, y: fy, pose: 'stand', facing: 1 });
  }
  L.back.push((c) => {
    // A mirror along the back wall.
    rect(c, box.x + 4, box.top + 10, box.w - 8, 22, 'rgba(200,225,240,0.45)');
    line(c, box.x + 20, box.top + 12, box.x + 34, box.top + 30, 'rgba(255,255,255,0.5)', 1);
  });
  L.fillStanding(['gym', 'work', 'stand', 'walk']);
  return L.plan({ window: null });
}

function lockers(L: Layout): RoomPlan {
  const { box } = L;
  const fy = box.floor;
  L.back.push((c) => {
    for (let x = box.x + 6; x + 12 < box.x + box.w - 6; x += 13) {
      rect(c, x, fy - 50, 12, 50, '#7d97b0');
      rect(c, x + 2, fy - 46, 8, 1.5, '#5d7590');
      rect(c, x + 9, fy - 30, 1.5, 4, '#ddd');
    }
  });
  L.front.push((c) => rect(c, box.x + 14, fy - 10, box.w - 28, 4, WOOD));
  L.spot('sit', { x: box.x + 24, y: fy - 4, pose: 'sit', facing: 1 });
  L.spot('sit', { x: box.x + box.w - 24, y: fy - 4, pose: 'sit', facing: -1 });
  L.take(box.w - 10);
  L.fillStanding(['stand', 'walk', 'work']);
  return L.plan({ window: null });
}

function barroom(L: Layout): RoomPlan {
  const { box } = L;
  const fy = box.floor;
  const counterW = Math.min(110, box.w - 70);
  const cx = box.x + box.w - counterW - 6;
  // Bottle shelf and a neon sign behind the counter.
  L.back.push((c) => {
    rect(c, cx + 6, box.top + 16, counterW - 12, 3, WOOD_DARK);
    rect(c, cx + 6, box.top + 32, counterW - 12, 3, WOOD_DARK);
    for (let i = 0; i * 7 + 10 < counterW - 12; i++) {
      const col = ['#6fbf73', '#c9873a', '#e8e0c8', '#8b3a3a', '#4a78c2'][hash(box.id, i) % 5];
      rect(c, cx + 10 + i * 7, box.top + 6, 4, 10, col);
      rect(c, cx + 11 + i * 7, box.top + 22, 3, 10, col);
    }
    const glow = 0.6 + Math.sin(box.t * 2) * 0.2;
    c.fillStyle = `rgba(255,90,200,${glow})`;
    c.font = 'bold 9px system-ui, sans-serif';
    c.textAlign = 'left';
    c.textBaseline = 'top';
    c.fillText('BAR', box.x + 10, box.top + 10);
  });
  L.spot('work', { x: cx + counterW / 2, y: fy, pose: 'stand', facing: -1 });
  L.front.push((c) => {
    rect(c, cx, fy - 22, counterW, 22, '#4a2d22');
    rect(c, cx - 4, fy - 25, counterW + 6, 4, '#8a5a3a');
    for (let i = 0; i * 26 + 10 < counterW; i++) circle(c, cx + 12 + i * 26, fy - 28, 2, 'rgba(255,220,140,0.9)');
  });
  // Stools in front of the counter, then a couple of small tables.
  for (let i = 0; i * 26 + 10 < counterW; i++) {
    const sx = cx + 12 + i * 26;
    L.back.push((c) => {
      rect(c, sx - 5, fy - 16, 10, 3, '#2b2b2b');
      rect(c, sx - 1, fy - 13, 2, 13, '#888');
    });
    for (const k of ['social', 'eat'] as const) L.spot(k, { x: sx, y: fy - 3, pose: 'sit', facing: 1 });
  }
  for (let x = L.take(40); x !== null && x + 40 < cx; x = L.take(40)) {
    const tx = x;
    L.front.push((c) => {
      rect(c, tx + 16, fy - 18, 10, 2, '#2b2b2b');
      rect(c, tx + 20, fy - 16, 2, 16, '#555');
    });
    L.spot('social', { x: tx + 10, y: fy, pose: 'stand', facing: 1 });
    L.spot('social', { x: tx + 32, y: fy, pose: 'stand', facing: -1 });
  }
  L.fillStanding(['social', 'stand']);
  return L.plan({ window: null });
}

export function planRoom(purpose: string, box: RoomBox, groundFloor: boolean): RoomPlan {
  const L = new Layout(box);
  switch (purpose) {
    case 'unit': return unit(L);
    case 'office': return office(L, box.buildingType === 'police');
    case 'meeting': return meeting(L);
    case 'pantry': return pantry(L);
    case 'lobby': return lobby(L, groundFloor);
    case 'stairwell': return stairwell(L);
    case 'rooftop': return rooftop(L);
    case 'salesfloor': return salesfloor(L);
    case 'storage': return storage(L);
    case 'dining': return dining(L);
    case 'kitchen': return kitchen(L);
    case 'ward': return ward(L);
    case 'emergency': return emergency(L);
    case 'cell': return cell(L);
    case 'classroom': return classroom(L);
    case 'staffroom': return office(L);
    case 'gymfloor': return gymfloor(L);
    case 'lockers': return lockers(L);
    case 'barroom': return barroom(L);
    default:
      L.fillStanding(['stand', 'walk', 'work', 'social']);
      return L.plan();
  }
}

/** Where a person doing this would like to be, best first. */
export function wants(action: ActionType | 'transit'): SpotKind[] {
  switch (action) {
    case 'sleep': return ['sleep', 'sit', 'stand'];
    case 'eat': return ['eat', 'sit', 'stand'];
    case 'work': return ['work', 'sit', 'stand'];
    case 'relax': return ['relax', 'sit', 'stand'];
    case 'socialize': return ['social', 'eat', 'sit', 'stand'];
    case 'shop':
    case 'steal': return ['browse', 'stand'];
    case 'stroll': return ['walk', 'stand'];
    case 'transit': return ['walk', 'stand'];
    case 'exercise': return ['gym', 'walk', 'stand'];
    case 'heal': return ['sleep', 'sit', 'stand'];
  }
}

export { HEAD_R };
