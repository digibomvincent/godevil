import type { BuildingType, Tile, World } from '../sim/world';
import type { Camera } from './camera';

const TILE_COLOR: Record<Tile, string> = {
  road: '#3b3f4a',
  sidewalk: '#9ea3ad',
  building: '#000', // drawn per building below
  park: '#6fae5f',
  empty: '#c9d6a3',
};

const BUILDING_COLOR: Record<BuildingType, string> = {
  apartment: '#d98e5b',
  office: '#6c8ebf',
  shop: '#e3c55a',
  restaurant: '#c8645a',
  hospital: '#f2f2f2',
  police: '#4a5a8a',
  park: '#6fae5f',
};

/** Draw the top-down city. Reads the world snapshot only; never mutates it. */
export function drawMap(ctx: CanvasRenderingContext2D, world: World, cam: Camera): void {
  const { map } = world;
  const s = cam.scale;

  ctx.fillStyle = '#1e2027';
  ctx.fillRect(0, 0, cam.viewW, cam.viewH);

  // Only visit tiles on screen.
  const tl = cam.screenToWorld(0, 0);
  const br = cam.screenToWorld(cam.viewW, cam.viewH);
  const x0 = Math.max(0, Math.floor(tl.x));
  const y0 = Math.max(0, Math.floor(tl.y));
  const x1 = Math.min(map.width - 1, Math.ceil(br.x));
  const y1 = Math.min(map.height - 1, Math.ceil(br.y));

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const tile = map.tiles[y * map.width + x];
      if (tile === 'building') continue;
      const p = cam.worldToScreen(x, y);
      ctx.fillStyle = TILE_COLOR[tile];
      // +1 px hides hairline seams between tiles.
      ctx.fillRect(Math.floor(p.x), Math.floor(p.y), Math.ceil(s) + 1, Math.ceil(s) + 1);
    }
  }

  drawLaneMarks(ctx, world, cam, x0, y0, x1, y1);

  for (const b of Object.values(world.buildings)) {
    const { x, y, w, h } = b.footprint;
    const p = cam.worldToScreen(x, y);
    const bw = w * s;
    const bh = h * s;
    if (p.x > cam.viewW || p.y > cam.viewH || p.x + bw < 0 || p.y + bh < 0) continue;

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
      drawTrees(ctx, world.seed, b.footprint, cam);
    }

    // Door marker.
    const d = cam.worldToScreen(b.entrance.x + 0.5, b.entrance.y + 0.5);
    ctx.fillStyle = '#ffe08a';
    ctx.beginPath();
    ctx.arc(d.x, d.y, Math.max(1.5, s * 0.18), 0, Math.PI * 2);
    ctx.fill();

    if (s >= 10) {
      const floors = b.type === 'park' ? '' : ` · ${b.floors.length}F`;
      const label = `${b.name}${floors}`;
      ctx.font = `${Math.round(Math.min(14, s * 0.7))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tx = p.x + bw / 2;
      const ty = p.y + bh / 2 + (b.type === 'hospital' ? bh * 0.32 : 0);
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.strokeText(label, tx, ty);
      ctx.fillStyle = '#fff';
      ctx.fillText(label, tx, ty);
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
): void {
  ctx.fillStyle = '#3f7d3a';
  for (let y = f.y; y < f.y + f.h; y++) {
    for (let x = f.x; x < f.x + f.w; x++) {
      const hash = Math.imul(x * 73856093 ^ y * 19349663 ^ seed, 2654435761) >>> 0;
      if (hash % 3 !== 0) continue;
      const p = cam.worldToScreen(x + 0.5, y + 0.5);
      ctx.beginPath();
      ctx.arc(p.x, p.y, cam.scale * 0.38, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
