/**
 * The player's own figure, drawn in code. It grows grander with rank:
 * 小天使 → 守護神 → 大天使 → 主神, and 小惡魔 → 惡魔 → 大惡魔 → 魔王.
 */
import type { Side } from '../sim/world';

type Ctx = CanvasRenderingContext2D;

interface Look {
  robe: string;
  trim: string;
  skin: string;
  wing: string;
  wingEdge: string;
  glow: string;
  /** Pairs of wings and how big they are (fraction of the figure height). */
  wingPairs: number;
  wingSize: number;
  /** Figure scale within the box: higher ranks stand taller. */
  scale: number;
}

const LOOKS: Record<Side, Look[]> = {
  god: [
    { robe: '#f4f1e8', trim: '#e8d9a8', skin: '#f6d9bd', wing: '#ffffff', wingEdge: '#d9dce6', glow: '255,236,170', wingPairs: 1, wingSize: 0.3, scale: 0.72 },
    { robe: '#fbf8ef', trim: '#e2bf55', skin: '#f3d2b3', wing: '#ffffff', wingEdge: '#e3d6a6', glow: '255,226,140', wingPairs: 1, wingSize: 0.45, scale: 0.84 },
    { robe: '#fff6dc', trim: '#d9a520', skin: '#f1cda9', wing: '#fffaf0', wingEdge: '#e6c15a', glow: '255,214,100', wingPairs: 2, wingSize: 0.48, scale: 0.9 },
    { robe: '#fff1c4', trim: '#c98a0b', skin: '#f1cda9', wing: '#fff8e6', wingEdge: '#f0b92c', glow: '255,200,60', wingPairs: 3, wingSize: 0.5, scale: 0.95 },
  ],
  demon: [
    { robe: '#c4413a', trim: '#7d1f1c', skin: '#e06a55', wing: '#5a1d23', wingEdge: '#2d0c10', glow: '255,90,60', wingPairs: 1, wingSize: 0.26, scale: 0.72 },
    { robe: '#8e2430', trim: '#3d0b12', skin: '#c9544a', wing: '#3e1219', wingEdge: '#1c0508', glow: '230,60,60', wingPairs: 1, wingSize: 0.44, scale: 0.84 },
    { robe: '#4f1a4f', trim: '#24062b', skin: '#a3455a', wing: '#2a0c30', wingEdge: '#12031a', glow: '190,70,255', wingPairs: 1, wingSize: 0.5, scale: 0.9 },
    { robe: '#1c1024', trim: '#8a1f2a', skin: '#7a3a52', wing: '#180a20', wingEdge: '#060109', glow: '200,40,90', wingPairs: 2, wingSize: 0.52, scale: 0.95 },
  ],
};

/**
 * Draw the avatar centred at (cx, cy) within a box `size` pixels tall. `t` (seconds) animates
 * the hovering and the wings; `alpha` fades it (apparitions fade in and out).
 */
export function drawAvatar(ctx: Ctx, side: Side, rank: number, cx: number, cy: number, size: number, t: number, alpha = 1): void {
  const r = Math.min(4, Math.max(1, Math.round(rank)));
  const look = LOOKS[side][r - 1];
  const h = size * look.scale;
  const bob = Math.sin(t * 2) * size * 0.02;
  const y = cy + bob;
  ctx.save();
  ctx.globalAlpha *= alpha;

  // Aura.
  const g = ctx.createRadialGradient(cx, y, 0, cx, y, size * (0.35 + r * 0.06));
  g.addColorStop(0, `rgba(${look.glow},${0.25 + r * 0.1})`);
  g.addColorStop(1, `rgba(${look.glow},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, y, size * (0.35 + r * 0.06), 0, Math.PI * 2);
  ctx.fill();

  if (side === 'god' && r >= 4) rays(ctx, cx, y - h * 0.18, size * 0.55, t, look.glow);
  if (side === 'demon' && r >= 3) flames(ctx, cx, y + h * 0.42, h * 0.75, t, r);

  // Wings, behind the body.
  const flap = Math.sin(t * (side === 'god' ? 3 : 4.5)) * 0.12;
  for (let i = look.wingPairs - 1; i >= 0; i--) {
    const size_ = h * look.wingSize * (1 - i * 0.18);
    const lift = -h * 0.12 - i * h * 0.12;
    for (const dir of [-1, 1]) {
      if (side === 'god') featherWing(ctx, cx + dir * h * 0.08, y + lift, size_, dir, flap + i * 0.25, look);
      else batWing(ctx, cx + dir * h * 0.08, y + lift, size_, dir, flap + i * 0.2, look);
    }
  }

  if (side === 'demon') tail(ctx, cx, y + h * 0.25, h, t, look);

  // Robe.
  const top = y - h * 0.2;
  const bottom = y + h * 0.42;
  ctx.fillStyle = look.robe;
  ctx.beginPath();
  ctx.moveTo(cx - h * 0.1, top);
  ctx.quadraticCurveTo(cx - h * 0.2, y + h * 0.1, cx - h * 0.24, bottom);
  ctx.lineTo(cx + h * 0.24, bottom);
  ctx.quadraticCurveTo(cx + h * 0.2, y + h * 0.1, cx + h * 0.1, top);
  ctx.closePath();
  ctx.fill();
  // Trim at the hem and down the front.
  ctx.fillStyle = look.trim;
  ctx.fillRect(cx - h * 0.24, bottom - h * 0.04, h * 0.48, h * 0.04);
  if (r >= 2) ctx.fillRect(cx - h * 0.015, top + h * 0.06, h * 0.03, bottom - top - h * 0.1);
  if (r >= 3) {
    // Shoulder plates / mantle.
    ctx.beginPath();
    ctx.ellipse(cx, top + h * 0.03, h * 0.16, h * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (side === 'demon' && r >= 4) cape(ctx, cx, top, bottom, h, t, look);

  // Arms.
  ctx.strokeStyle = look.robe;
  ctx.lineCap = 'round';
  ctx.lineWidth = h * 0.07;
  ctx.beginPath();
  ctx.moveTo(cx - h * 0.1, top + h * 0.06);
  ctx.lineTo(cx - h * 0.2, y + h * 0.08);
  ctx.moveTo(cx + h * 0.1, top + h * 0.06);
  ctx.lineTo(cx + h * 0.2, y + h * 0.08);
  ctx.stroke();
  ctx.fillStyle = look.skin;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + dir * h * 0.2, y + h * 0.09, h * 0.035, 0, Math.PI * 2);
    ctx.fill();
  }

  // Head.
  const headY = top - h * 0.1;
  const headR = h * 0.1;
  ctx.fillStyle = look.skin;
  ctx.beginPath();
  ctx.arc(cx, headY, headR, 0, Math.PI * 2);
  ctx.fill();
  // Eyes: kind for gods, glowing for demons.
  if (side === 'god') {
    ctx.strokeStyle = 'rgba(60,40,30,0.8)';
    ctx.lineWidth = Math.max(1, h * 0.012);
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(cx + dir * headR * 0.38, headY + headR * 0.05, headR * 0.16, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = r >= 3 ? '#ffe14a' : '#ffd0a0';
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(cx + dir * headR * 0.38, headY, headR * 0.18, headR * 0.1, dir * -0.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (side === 'god') halo(ctx, cx, headY - headR * 1.35, headR, r, t);
  else horns(ctx, cx, headY, headR, r);
  if (r >= 4) crown(ctx, cx, headY - headR * (side === 'god' ? 0.95 : 0.9), headR, side);

  ctx.restore();
}

function featherWing(ctx: Ctx, x: number, y: number, s: number, dir: number, flap: number, look: Look): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(dir * (-0.35 + flap));
  ctx.scale(dir, 1);
  ctx.fillStyle = look.wing;
  ctx.strokeStyle = look.wingEdge;
  ctx.lineWidth = Math.max(1, s * 0.03);
  // Three rows of feathers.
  for (let row = 0; row < 3; row++) {
    const len = s * (1 - row * 0.22);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.6, -len * 0.55, len, -len * 0.25 + row * s * 0.12);
    ctx.quadraticCurveTo(len * 0.65, len * 0.1 + row * s * 0.12, 0, s * 0.16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function batWing(ctx: Ctx, x: number, y: number, s: number, dir: number, flap: number, look: Look): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(dir * (-0.25 + flap));
  ctx.scale(dir, 1);
  ctx.fillStyle = look.wing;
  ctx.strokeStyle = look.wingEdge;
  ctx.lineWidth = Math.max(1, s * 0.035);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(s * 0.55, -s * 0.6);
  ctx.lineTo(s, -s * 0.45);
  // Scalloped lower edge.
  ctx.quadraticCurveTo(s * 0.82, -s * 0.12, s * 0.9, s * 0.08);
  ctx.quadraticCurveTo(s * 0.62, -s * 0.05, s * 0.58, s * 0.2);
  ctx.quadraticCurveTo(s * 0.35, s * 0.02, s * 0.25, s * 0.25);
  ctx.quadraticCurveTo(s * 0.12, s * 0.08, 0, s * 0.14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Finger bones.
  ctx.beginPath();
  ctx.moveTo(s * 0.55, -s * 0.6);
  ctx.lineTo(s * 0.9, s * 0.08);
  ctx.moveTo(s * 0.55, -s * 0.6);
  ctx.lineTo(s * 0.58, s * 0.2);
  ctx.moveTo(s * 0.55, -s * 0.6);
  ctx.lineTo(s * 0.25, s * 0.25);
  ctx.stroke();
  ctx.restore();
}

function halo(ctx: Ctx, cx: number, y: number, headR: number, rank: number, t: number): void {
  ctx.save();
  ctx.strokeStyle = `rgba(255,${210 + rank * 8},${90 + rank * 10},${0.75 + Math.sin(t * 3) * 0.15})`;
  ctx.lineWidth = Math.max(1.5, headR * (0.14 + rank * 0.04));
  ctx.shadowColor = 'rgba(255,220,120,0.9)';
  ctx.shadowBlur = headR * rank * 0.5;
  ctx.beginPath();
  ctx.ellipse(cx, y, headR * (0.85 + rank * 0.08), headR * 0.28, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function horns(ctx: Ctx, cx: number, headY: number, headR: number, rank: number): void {
  const len = headR * (0.5 + rank * 0.35);
  ctx.fillStyle = rank >= 3 ? '#1a1014' : '#f1e4cf';
  for (const dir of [-1, 1]) {
    const bx = cx + dir * headR * 0.55;
    const by = headY - headR * 0.6;
    ctx.beginPath();
    ctx.moveTo(bx - dir * headR * 0.22, by + headR * 0.15);
    ctx.quadraticCurveTo(bx + dir * len * 0.7, by - len * 0.1, bx + dir * len * (rank >= 3 ? 0.9 : 0.3), by - len);
    ctx.quadraticCurveTo(bx + dir * len * 0.3, by - len * 0.15, bx + dir * headR * 0.2, by + headR * 0.1);
    ctx.closePath();
    ctx.fill();
  }
}

function crown(ctx: Ctx, cx: number, y: number, headR: number, side: Side): void {
  const w = headR * 1.3;
  const h = headR * 0.6;
  ctx.fillStyle = side === 'god' ? '#ffd24a' : '#8c1b2a';
  ctx.strokeStyle = side === 'god' ? '#b9860b' : '#3a0610';
  ctx.lineWidth = Math.max(1, headR * 0.08);
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, y);
  for (let i = 0; i <= 4; i++) {
    const x = cx - w / 2 + (w * i) / 4;
    ctx.lineTo(x, y - (i % 2 === 0 ? h : h * 0.45));
  }
  ctx.lineTo(cx + w / 2, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function rays(ctx: Ctx, cx: number, cy: number, len: number, t: number, glow: string): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(t * 0.15);
  ctx.fillStyle = `rgba(${glow},0.18)`;
  for (let i = 0; i < 12; i++) {
    ctx.rotate((Math.PI * 2) / 12);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(len, -len * 0.07);
    ctx.lineTo(len, len * 0.07);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function flames(ctx: Ctx, cx: number, baseY: number, h: number, t: number, rank: number): void {
  const n = 7;
  for (let i = 0; i < n; i++) {
    const x = cx + (i - (n - 1) / 2) * h * 0.11;
    const fh = h * (0.35 + 0.25 * Math.sin(t * 7 + i * 1.7) + (rank - 3) * 0.15) * (1 - Math.abs(i - 3) * 0.15);
    for (const [k, color] of [
      [1, 'rgba(150,20,60,0.55)'],
      [0.6, 'rgba(255,90,40,0.6)'],
    ] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x - h * 0.07 * k, baseY);
      ctx.quadraticCurveTo(x, baseY - fh * k * 1.2, x + Math.sin(t * 5 + i) * h * 0.03, baseY - fh * k);
      ctx.quadraticCurveTo(x, baseY - fh * k * 0.4, x + h * 0.07 * k, baseY);
      ctx.fill();
    }
  }
}

function tail(ctx: Ctx, cx: number, y: number, h: number, t: number, look: Look): void {
  const sway = Math.sin(t * 2.5) * h * 0.06;
  const ex = cx + h * 0.42;
  const ey = y + h * 0.05 + sway;
  ctx.strokeStyle = look.skin;
  ctx.lineWidth = Math.max(1.5, h * 0.025);
  ctx.beginPath();
  ctx.moveTo(cx + h * 0.1, y);
  ctx.bezierCurveTo(cx + h * 0.35, y + h * 0.25, cx + h * 0.3, y - h * 0.1, ex, ey);
  ctx.stroke();
  ctx.fillStyle = look.skin;
  ctx.beginPath();
  ctx.moveTo(ex - h * 0.03, ey + h * 0.02);
  ctx.lineTo(ex + h * 0.06, ey - h * 0.05);
  ctx.lineTo(ex + h * 0.01, ey + h * 0.06);
  ctx.closePath();
  ctx.fill();
}

function cape(ctx: Ctx, cx: number, top: number, bottom: number, h: number, t: number, look: Look): void {
  const wave = Math.sin(t * 2) * h * 0.03;
  ctx.fillStyle = look.trim;
  ctx.globalCompositeOperation = 'destination-over';
  ctx.beginPath();
  ctx.moveTo(cx - h * 0.14, top);
  ctx.lineTo(cx - h * 0.34 + wave, bottom + h * 0.04);
  ctx.lineTo(cx + h * 0.34 + wave, bottom + h * 0.04);
  ctx.lineTo(cx + h * 0.14, top);
  ctx.closePath();
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}
