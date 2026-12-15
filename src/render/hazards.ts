/** Drawing for incidents (fire, smoke, typhoon rain, blackout notices), shared by map and cutaway. */
import type { Apparition, Side } from '../sim/world';
import { drawAvatar } from './avatar';
import { hash } from './style';

type Ctx = CanvasRenderingContext2D;

/**
 * Licking flames along the bottom of a box. `size` is the flame height in pixels;
 * `t` in seconds keeps them flickering.
 */
export function drawFlames(ctx: Ctx, x: number, y: number, w: number, h: number, size: number, t: number, seed: string): void {
  const n = Math.max(2, Math.round(w / (size * 0.7)));
  ctx.save();
  // Hot glow behind the flames.
  const g = ctx.createLinearGradient(0, y + h, 0, y + h - size * 2.2);
  g.addColorStop(0, 'rgba(255,120,30,0.55)');
  g.addColorStop(1, 'rgba(255,80,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x, y + h - size * 2.2, w, size * 2.2);
  for (let i = 0; i < n; i++) {
    const cx = x + ((i + 0.5) / n) * w;
    const phase = (hash(seed, i, 7) % 100) / 15;
    const fh = size * (0.75 + 0.35 * Math.sin(t * 9 + phase) + 0.15 * Math.sin(t * 23 + phase * 2));
    const fw = (w / n) * 0.75;
    for (const [scale, color] of [
      [1, '#e8421c'],
      [0.68, '#ff9a1f'],
      [0.38, '#ffe066'],
    ] as const) {
      const hh = fh * scale;
      const ww = fw * scale;
      const sway = Math.sin(t * 6 + phase) * ww * 0.25;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(cx - ww / 2, y + h);
      ctx.quadraticCurveTo(cx - ww / 2, y + h - hh * 0.55, cx + sway, y + h - hh);
      ctx.quadraticCurveTo(cx + ww / 2, y + h - hh * 0.55, cx + ww / 2, y + h);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Billowing dark smoke rising from (cx, cy), spreading to about `w` wide. */
export function drawSmoke(ctx: Ctx, cx: number, cy: number, w: number, t: number, seed: string): void {
  ctx.save();
  for (let i = 0; i < 9; i++) {
    const speed = 0.12 + (hash(seed, i, 3) % 100) / 1000;
    const life = (t * speed + i / 9) % 1;
    const drift = Math.sin(i * 2.1 + t * 0.4) * w * 0.25 + life * w * 0.35;
    const r = w * (0.12 + life * 0.35);
    ctx.fillStyle = `rgba(55,52,56,${0.55 * (1 - life)})`;
    ctx.beginPath();
    ctx.arc(cx + drift - w * 0.1, cy - life * w * 1.6, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Wind-driven rain over a whole area, with a grey storm tint. */
export function drawRain(ctx: Ctx, x: number, y: number, w: number, h: number, t: number): void {
  ctx.save();
  ctx.fillStyle = 'rgba(40,48,62,0.32)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(200,215,235,0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const drops = Math.round((w * h) / 2600);
  for (let i = 0; i < drops; i++) {
    const fx = (hash('rain', i, 1) % 10000) / 10000;
    const fy = (hash('rain', i, 2) % 10000) / 10000;
    const fall = (fy + t * 1.6) % 1;
    const px = x + ((fx + fall * 0.35) % 1) * w;
    const py = y + fall * h;
    ctx.moveTo(px, py);
    ctx.lineTo(px - 7, py + 16);
  }
  ctx.stroke();
  // Now and then a flash of lightning.
  const flash = Math.sin(t * 0.7) > 0.995 || Math.sin(t * 1.3 + 2) > 0.997;
  if (flash) {
    ctx.fillStyle = 'rgba(230,235,255,0.25)';
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();
}

/** A small pill label such as "🔥 火災中" centred at (cx, cy). */
export function hazardTag(ctx: Ctx, text: string, cx: number, cy: number, color: string, size = 12): void {
  ctx.save();
  ctx.font = `bold ${size}px system-ui, sans-serif`;
  const w = ctx.measureText(text).width + size;
  const h = size * 1.6;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, cy - h / 2, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

/** 0–1: apparitions fade in over a few game minutes and out at the end. */
export function apparitionAlpha(a: Apparition, time: number, alpha = 0): number {
  const t = time + alpha;
  return Math.max(0, Math.min(1, (t - a.start) / 3, (a.until - t) / 5));
}

/** The player standing in the city: a column of light (or shadow) with the figure in it. */
export function drawApparition(ctx: Ctx, side: Side, rank: number, cx: number, footY: number, size: number, t: number, alpha: number): void {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const g = ctx.createLinearGradient(0, footY - size * 2.2, 0, footY);
  if (side === 'god') {
    g.addColorStop(0, 'rgba(255,240,180,0)');
    g.addColorStop(1, 'rgba(255,236,160,0.45)');
  } else {
    g.addColorStop(0, 'rgba(60,0,40,0)');
    g.addColorStop(1, 'rgba(90,10,60,0.5)');
  }
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.25, footY - size * 2.2);
  ctx.lineTo(cx + size * 0.25, footY - size * 2.2);
  ctx.lineTo(cx + size * 0.55, footY);
  ctx.lineTo(cx - size * 0.55, footY);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  drawAvatar(ctx, side, rank, cx, footY - size * 0.5, size, t, alpha);
}
