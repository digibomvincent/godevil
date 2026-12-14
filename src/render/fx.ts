import type { Side } from '../sim/world';

/** Short-lived visual feedback (render-side only; never part of the world state). */
export interface Fx {
  kind: 'burst' | 'text' | 'wave';
  residentId: string | null;
  text?: string;
  side: Side;
  /** performance.now() / 1000 when it started. */
  t0: number;
}

const LIFE = { burst: 0.9, text: 2.8, wave: 1.8 };

export const SIDE_COLOR: Record<Side, { main: string; glow: string; text: string }> = {
  god: { main: '#ffd75e', glow: 'rgba(255,215,94,', text: '#fff6cf' },
  demon: { main: '#b04dff', glow: 'rgba(176,77,255,', text: '#f1d9ff' },
};

export class Effects {
  list: Fx[] = [];

  add(fx: Omit<Fx, 't0'>, now: number): void {
    this.list.push({ ...fx, t0: now });
  }

  prune(now: number): void {
    this.list = this.list.filter((f) => now - f.t0 < LIFE[f.kind]);
  }

  /** Effects whose start is still ahead are not shown yet. */
  static started(f: Fx, now: number): boolean {
    return now >= f.t0;
  }

  /** 0..1 progress of an effect. */
  static progress(f: Fx, now: number): number {
    return Math.max(0, Math.min(1, (now - f.t0) / LIFE[f.kind]));
  }
}

/** Keeps floating texts drawn in one frame from landing on top of each other. */
export class TextStack {
  private placed: { x: number; y: number }[] = [];

  /** The y to draw at: nudged upward past any text already near (x, y). */
  place(x: number, y: number): number {
    let yy = y;
    for (let moved = true; moved; ) {
      moved = false;
      for (const q of this.placed) {
        if (Math.abs(q.x - x) < 90 && Math.abs(q.y - yy) < 17) {
          yy = q.y - 17;
          moved = true;
        }
      }
    }
    this.placed.push({ x, y: yy });
    return yy;
  }
}

export function drawBurst(ctx: CanvasRenderingContext2D, x: number, y: number, side: Side, p: number, scale = 1): void {
  const c = SIDE_COLOR[side];
  ctx.strokeStyle = `${c.glow}${1 - p})`;
  ctx.lineWidth = 3 * (1 - p) + 1;
  ctx.beginPath();
  ctx.arc(x, y, (8 + p * 34) * scale, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + p;
    const d = (6 + p * 26) * scale;
    ctx.fillStyle = `${c.glow}${1 - p})`;
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, 2.2 * (1 - p) + 0.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawFloatText(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, side: Side, p: number): void {
  const c = SIDE_COLOR[side];
  const a = p < 0.15 ? p / 0.15 : p > 0.7 ? (1 - p) / 0.3 : 1;
  ctx.font = '600 13px system-ui, "PingFang TC", "Noto Sans TC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.lineWidth = 3.5;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = `rgba(20,10,30,${0.75 * a})`;
  const yy = y - 14 - p * 26;
  ctx.strokeText(text, x, yy);
  ctx.fillStyle = c.text;
  ctx.globalAlpha = a;
  ctx.fillText(text, x, yy);
  ctx.globalAlpha = 1;
}

/** City-wide spell: a coloured wash and a ring sweeping out from the centre. */
export function drawWave(ctx: CanvasRenderingContext2D, w: number, h: number, side: Side, p: number): void {
  const c = SIDE_COLOR[side];
  ctx.fillStyle = `${c.glow}${0.28 * Math.sin(p * Math.PI)})`;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = `${c.glow}${0.8 * (1 - p)})`;
  ctx.lineWidth = 10 * (1 - p) + 2;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, p * Math.hypot(w, h) * 0.6, 0, Math.PI * 2);
  ctx.stroke();
}

/** Soft pulsing halo behind someone under a spell. */
export function drawAura(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, side: Side, t: number): void {
  const c = SIDE_COLOR[side];
  const pulse = 0.55 + Math.sin(t * 3) * 0.2;
  const g = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
  g.addColorStop(0, `${c.glow}${0.55 * pulse})`);
  g.addColorStop(1, `${c.glow}0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}
