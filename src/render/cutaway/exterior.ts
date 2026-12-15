import type { Building, BuildingType } from '../../sim/world';
import { hash } from '../style';
import { type Ctx, circle, line, mix, rect, rrect, shade } from './draw';

/** Exterior material and interior wall/floor colours per building type. */
export const MATERIAL: Record<BuildingType, { shell: string; wall: string; floor: string; trim: string }> = {
  apartment: { shell: '#b0624a', wall: '#f1e4cf', floor: '#9b6b45', trim: '#d9c4a3' },
  office: { shell: '#4d6684', wall: '#e7ecf1', floor: '#7f8a99', trim: '#c9d2dc' },
  shop: { shell: '#d8b24a', wall: '#f5f1e8', floor: '#d4cdc0', trim: '#e9d9a9' },
  restaurant: { shell: '#93413a', wall: '#ecd6bb', floor: '#74492c', trim: '#c79c6e' },
  hospital: { shell: '#e4ebee', wall: '#eaf3f1', floor: '#c9d6d4', trim: '#bcd0d6' },
  police: { shell: '#34446e', wall: '#dfe4ec', floor: '#8a8e96', trim: '#b8c0cf' },
  park: { shell: '#6fae5f', wall: '#ffffff', floor: '#6fae5f', trim: '#ffffff' },
  school: { shell: '#c98a4b', wall: '#f3ecd8', floor: '#b08a5c', trim: '#e6cf9f' },
  gym: { shell: '#3f7f7b', wall: '#e3ecec', floor: '#4a4f57', trim: '#b9d4d2' },
  bar: { shell: '#3a2440', wall: '#4b3046', floor: '#3a2a22', trim: '#8a5a7a' },
};

type Stop = [number, string, string];
const SKY: Stop[] = [
  [0, '#0a1130', '#18214b'],
  [4.6, '#0d1536', '#222b58'],
  [6.1, '#4a5891', '#f2a978'],
  [7.6, '#78b1e6', '#cfe6f7'],
  [16.4, '#74ade2', '#d3e8f5'],
  [18.2, '#536ca9', '#f59c6a'],
  [19.6, '#1f2a5c', '#5a4979'],
  [21, '#0a1130', '#18214b'],
  [24, '#0a1130', '#18214b'],
];

/** Top and horizon colours of the sky at an hour. */
export function skyAt(hour: number): { top: string; bottom: string } {
  for (let i = 0; i < SKY.length - 1; i++) {
    const [h0, t0, b0] = SKY[i];
    const [h1, t1, b1] = SKY[i + 1];
    if (hour >= h0 && hour <= h1) {
      const k = (hour - h0) / (h1 - h0);
      return { top: mix(t0, t1, k), bottom: mix(b0, b1, k) };
    }
  }
  return { top: SKY[0][1], bottom: SKY[0][2] };
}

export function drawSky(ctx: Ctx, w: number, h: number, hour: number, dark: number, seed: string): void {
  const sky = skyAt(hour);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, sky.top);
  g.addColorStop(Math.min(1, 600 / Math.max(h, 1)), sky.bottom);
  g.addColorStop(1, sky.bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  if (dark > 0.3) {
    const a = (dark - 0.3) * 2.5;
    for (let i = 0; i < 60; i++) {
      const s = hash(seed, 'star', i);
      const x = (s % 1000) / 1000 * w;
      const y = ((s >>> 10) % 1000) / 1000 * Math.min(h, 500);
      ctx.fillStyle = `rgba(255,255,240,${a * (0.4 + ((s >>> 20) % 6) / 10)})`;
      ctx.fillRect(x, y, 1.3, 1.3);
    }
  }
}

/** Distant buildings peeking out behind the roof line. */
export function drawSkyline(ctx: Ctx, w: number, baseY: number, hour: number, dark: number, seed: string): void {
  const sky = skyAt(hour);
  const far = mix(sky.bottom, '#1b2240', 0.45);
  const near = mix(sky.bottom, '#151a30', 0.65);
  for (const [layer, color] of [[0, far], [1, near]] as const) {
    let x = -10;
    let i = 0;
    while (x < w) {
      const s = hash(seed, 'sky', layer, i++);
      const bw = 18 + (s % 34);
      const bh = (layer ? 18 : 34) + ((s >>> 8) % (layer ? 40 : 60));
      rect(ctx, x, baseY - bh, bw, bh + 400, color);
      if (dark > 0.25) {
        for (let wy = baseY - bh + 5; wy < baseY - 2; wy += 7) {
          for (let wx = x + 3; wx < x + bw - 3; wx += 6) {
            if (hash(s, wx, wy) % 5 === 0) rect(ctx, wx, wy, 2, 3, `rgba(255,214,140,${dark})`);
          }
        }
      }
      if ((s >>> 16) % 5 === 0) rect(ctx, x + bw / 2, baseY - bh - 10, 1, 10, color);
      x += bw + 2;
    }
  }
}

/** Street at the foot of the building: sidewalk, kerb, road, a lamp post and a tree. */
export function drawStreet(ctx: Ctx, w: number, y: number, h: number, dark: number, t: number): void {
  rect(ctx, 0, y, w, 9, '#b9b4ab');
  for (let x = 0; x < w; x += 16) rect(ctx, x, y, 1, 9, '#a29d94');
  rect(ctx, 0, y + 9, w, 3, '#8b867e');
  rect(ctx, 0, y + 12, w, h - 12, '#3c3f47');
  ctx.setLineDash([12, 10]);
  line(ctx, -((t * 30) % 22), y + 12 + (h - 12) / 2, w, y + 12 + (h - 12) / 2, 'rgba(255,255,255,0.45)', 2);
  ctx.setLineDash([]);
  if (dark > 0.05) {
    rect(ctx, 0, y, w, h, `rgba(8,12,32,${dark * 0.9})`);
  }
  // Lamp post on the left.
  const lx = 10;
  rect(ctx, lx, y - 64, 2.5, 64, '#3b3f46');
  rect(ctx, lx, y - 64, 10, 2.5, '#3b3f46');
  rrect(ctx, lx + 7, y - 63, 7, 4, 2, dark > 0.1 ? '#ffe6a8' : '#9aa0a8');
  if (dark > 0.1) {
    const g = ctx.createRadialGradient(lx + 10, y - 58, 2, lx + 10, y - 40, 50);
    g.addColorStop(0, `rgba(255,220,150,${dark * 0.8})`);
    g.addColorStop(1, 'rgba(255,220,150,0)');
    ctx.fillStyle = g;
    ctx.fillRect(lx - 40, y - 70, 100, 90);
  }
}

/** Outer shell (side walls and floor slabs show through the gaps between rooms). */
export function drawShell(ctx: Ctx, b: Building, x0: number, x1: number, top: number, bottom: number): void {
  const m = MATERIAL[b.type];
  rect(ctx, x0, top, x1 - x0, bottom - top, m.shell);
  // Texture.
  if (b.type === 'apartment' || b.type === 'restaurant' || b.type === 'school') {
    for (let y = top + 4; y < bottom; y += 5) {
      line(ctx, x0, y, x1, y, shade(m.shell, -0.1), 0.6);
    }
  } else if (b.type === 'office') {
    for (let x = x0 + 3; x < x1; x += 12) rect(ctx, x, top, 1, bottom - top, shade(m.shell, 0.15));
  }
}

/** Roof parapet and signage. `roofY` is the top of the highest floor. */
export function drawRoof(ctx: Ctx, b: Building, x0: number, x1: number, roofY: number, dark: number, t: number): void {
  const m = MATERIAL[b.type];
  const w = x1 - x0;
  rect(ctx, x0 - 2, roofY - 8, w + 4, 8, shade(m.shell, -0.15));
  rect(ctx, x0 - 2, roofY - 9, w + 4, 2, shade(m.shell, 0.2));
  const night = dark > 0.15;
  const s = hash(b.id);

  const sign = (text: string, color: string, glow: string) => {
    ctx.font = 'bold 13px system-ui, "PingFang TC", "Noto Sans TC", sans-serif';
    const tw = ctx.measureText(text).width + 18;
    const sx = x0 + w / 2 - tw / 2;
    rect(ctx, sx + 8, roofY - 16, 2, 8, '#555');
    rect(ctx, sx + tw - 10, roofY - 16, 2, 8, '#555');
    rrect(ctx, sx, roofY - 38, tw, 22, 4, color);
    ctx.fillStyle = night ? glow : '#fff';
    if (night) {
      ctx.shadowColor = glow;
      ctx.shadowBlur = 10;
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x0 + w / 2, roofY - 27);
    ctx.shadowBlur = 0;
  };

  switch (b.type) {
    case 'office': {
      for (let i = 0; i < 3; i++) rect(ctx, x0 + 12 + i * 22, roofY - 22, 18, 14, '#8d949c');
      const ax = x1 - 24;
      rect(ctx, ax, roofY - 60, 2, 52, '#666');
      circle(ctx, ax + 1, roofY - 61, 2.5, night && Math.sin(t * 3) > 0 ? '#ff3b30' : '#7a2a2a');
      break;
    }
    case 'shop':
      sign(b.name.replace(/\s*\d+\s*號$/, ''), '#2f8f5b', '#b9ffd5');
      break;
    case 'restaurant': {
      sign(b.name.replace(/\s*\d+\s*號$/, ''), '#5a1f1a', '#ffcf7a');
      const cx = x1 - 26;
      rect(ctx, cx, roofY - 34, 10, 26, '#6b5a52');
      for (let i = 0; i < 3; i++) {
        const p = (t * 0.25 + i / 3) % 1;
        ctx.fillStyle = `rgba(220,220,220,${0.45 * (1 - p)})`;
        ctx.beginPath();
        ctx.arc(cx + 5 + p * 10, roofY - 38 - p * 30, 3 + p * 6, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'hospital': {
      const cx = x0 + w / 2;
      rrect(ctx, cx - 18, roofY - 46, 36, 36, 4, '#ffffff');
      rect(ctx, cx - 4, roofY - 41, 8, 26, '#e03a3a');
      rect(ctx, cx - 13, roofY - 32, 26, 8, '#e03a3a');
      if (night) {
        ctx.fillStyle = 'rgba(255,80,80,0.18)';
        ctx.beginPath();
        ctx.arc(cx, roofY - 28, 30, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'police': {
      sign('警察局', '#1f2c52', '#cfe0ff');
      const lx = x1 - 20;
      rrect(ctx, lx, roofY - 18, 12, 9, 3, Math.sin(t * 5) > 0 ? '#3b6cff' : '#ff3b4a');
      break;
    }
    case 'school': {
      sign('學校', '#2f5a46', '#d8ffe8');
      // Flag pole.
      const fx = x1 - 18;
      rect(ctx, fx, roofY - 64, 2, 56, '#888');
      const wave = Math.sin(t * 3) * 2;
      ctx.fillStyle = '#d9423b';
      ctx.beginPath();
      ctx.moveTo(fx + 2, roofY - 63);
      ctx.lineTo(fx + 20, roofY - 58 + wave);
      ctx.lineTo(fx + 2, roofY - 52);
      ctx.fill();
      break;
    }
    case 'gym':
      sign('健身房', '#16615d', '#9ffff4');
      break;
    case 'bar': {
      const glow = night ? '#ff6ad5' : '#fff';
      sign('酒吧', '#24102a', glow);
      break;
    }
    case 'apartment': {
      if (s % 2) {
        const ax = x0 + 20 + (s % 40);
        rect(ctx, ax, roofY - 30, 1.5, 22, '#666');
        line(ctx, ax - 8, roofY - 26, ax + 9, roofY - 26, '#666', 1.5);
        line(ctx, ax - 5, roofY - 21, ax + 6, roofY - 21, '#666', 1.5);
      }
      break;
    }
    default:
      break;
  }
}

/** Shop awning above the ground floor. */
export function drawAwning(ctx: Ctx, b: Building, x0: number, x1: number, y: number): void {
  if (b.type !== 'shop' && b.type !== 'restaurant' && b.type !== 'bar') return;
  const colors = b.type === 'shop' ? ['#2f8f5b', '#f4f1e8'] : b.type === 'bar' ? ['#2a1430', '#7a2f6b'] : ['#a83a32', '#f4e6d4'];
  const w = x1 - x0;
  const n = Math.max(4, Math.round(w / 14));
  for (let i = 0; i < n; i++) {
    rect(ctx, x0 + (w * i) / n, y, w / n + 0.5, 8, colors[i % 2]);
    ctx.fillStyle = colors[i % 2];
    ctx.beginPath();
    ctx.arc(x0 + (w * (i + 0.5)) / n, y + 8, w / n / 2, 0, Math.PI);
    ctx.fill();
  }
}
