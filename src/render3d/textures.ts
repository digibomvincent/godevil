/** Textures drawn in code for the 3D view: the ground, building facades, icon sprites. */
import * as THREE from 'three';
import { SEASON_GROUND, hash } from '../render/style';
import type { Season } from '../sim/time';
import type { BuildingType, TileMap } from '../sim/world';

const PX = 24;

const TILE_COLOR = { road: '#43474f', sidewalk: '#a8acb3', building: '#8c8f94', park: '#000', empty: '#000' };

/** The whole map painted once: roads with lane marks, sidewalks, grass. Redrawn when the season turns. */
export function groundTexture(map: TileMap, season: Season): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = map.width * PX;
  c.height = map.height * PX;
  const ctx = c.getContext('2d')!;
  const ground = SEASON_GROUND[season];
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= map.width || y >= map.height ? null : map.tiles[y * map.width + x]);
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const t = at(x, y)!;
      ctx.fillStyle = t === 'park' || t === 'empty' ? ground[t] : TILE_COLOR[t];
      ctx.fillRect(x * PX, y * PX, PX, PX);
      if (t === 'sidewalk') {
        // Paving joints.
        ctx.strokeStyle = 'rgba(0,0,0,0.08)';
        ctx.strokeRect(x * PX + 0.5, y * PX + 0.5, PX - 1, PX - 1);
      }
      if (t === 'park' || t === 'empty') {
        // A little texture in the grass.
        ctx.fillStyle = 'rgba(0,0,0,0.05)';
        for (let i = 0; i < 4; i++) {
          const h = hash(x, y, i);
          ctx.fillRect(x * PX + (h % PX), y * PX + ((h >>> 8) % PX), 2, 2);
        }
      }
    }
  }
  // Dashed centre lines where a road runs between two roads two tiles wide.
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (at(x, y) !== 'road') continue;
      const horiz = at(x, y + 1) === 'road' && at(x, y - 1) !== 'road' && at(x, y + 2) !== 'road';
      const vert = at(x + 1, y) === 'road' && at(x - 1, y) !== 'road' && at(x + 2, y) !== 'road';
      if (horiz && x % 2 === 0) ctx.fillRect(x * PX + 4, (y + 1) * PX - 1, PX - 8, 2);
      if (vert && y % 2 === 0) ctx.fillRect((x + 1) * PX - 1, y * PX + 4, 2, PX - 8);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Window cells per side of a facade atlas: windows vary (and light up) across an 8×8 block. */
export const ATLAS = 8;

const FACADE: Record<BuildingType, { wall: string; glass: string; frame: string; tall?: boolean }> = {
  apartment: { wall: '#d98e5b', glass: '#5d7590', frame: '#f3e3cf' },
  office: { wall: '#7d9cc9', glass: '#38506f', frame: '#c9d6e8', tall: true },
  shop: { wall: '#e3c55a', glass: '#7fb0c9', frame: '#fff4c4', tall: true },
  restaurant: { wall: '#c8645a', glass: '#5b4a40', frame: '#f6dcc8' },
  hospital: { wall: '#f2f2f2', glass: '#7fa4bf', frame: '#d6dde3' },
  police: { wall: '#4a5a8a', glass: '#2c3550', frame: '#c4cbe0' },
  park: { wall: '#6fae5f', glass: '#6fae5f', frame: '#6fae5f' },
  school: { wall: '#e3a857', glass: '#5d7590', frame: '#fbf0dc' },
  gym: { wall: '#4fa39d', glass: '#30525a', frame: '#d4efec', tall: true },
  bar: { wall: '#6b3f78', glass: '#2a1b30', frame: '#c9a6d6' },
};

/**
 * Facade atlas for one building type: `map` by day, `emissive` with some windows lit at night.
 * Each cell is one tile wide and one floor high.
 */
export function facadeTextures(type: BuildingType, seed: string): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const cell = 32;
  const f = FACADE[type];
  const day = document.createElement('canvas');
  const night = document.createElement('canvas');
  day.width = day.height = night.width = night.height = cell * ATLAS;
  const d = day.getContext('2d')!;
  const n = night.getContext('2d')!;
  d.fillStyle = f.wall;
  d.fillRect(0, 0, day.width, day.height);
  n.fillStyle = '#000';
  n.fillRect(0, 0, night.width, night.height);
  for (let row = 0; row < ATLAS; row++) {
    for (let col = 0; col < ATLAS; col++) {
      const x = col * cell;
      const y = row * cell;
      const [wx, wy, ww, wh] = f.tall ? [4, 5, cell - 8, cell - 9] : [8, 8, cell - 16, cell - 13];
      d.fillStyle = f.frame;
      d.fillRect(x + wx - 2, y + wy - 2, ww + 4, wh + 4);
      d.fillStyle = f.glass;
      d.fillRect(x + wx, y + wy, ww, wh);
      // Sky reflection.
      d.fillStyle = 'rgba(255,255,255,0.18)';
      d.beginPath();
      d.moveTo(x + wx, y + wy + wh * 0.6);
      d.lineTo(x + wx + ww * 0.6, y + wy);
      d.lineTo(x + wx + ww * 0.85, y + wy);
      d.lineTo(x + wx, y + wy + wh * 0.9);
      d.fill();
      // Floor line.
      d.fillStyle = 'rgba(0,0,0,0.12)';
      d.fillRect(x, y + cell - 2, cell, 2);
      const lit = hash(seed, row, col) % 100 < 55;
      if (lit) {
        n.fillStyle = hash(seed, col, row) % 3 === 0 ? '#ffe7b0' : '#ffc874';
        n.fillRect(x + wx, y + wy, ww, wh);
      }
    }
  }
  const make = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: make(day, true), emissive: make(night, true) };
}

const iconCache = new Map<string, THREE.SpriteMaterial>();

/** A sprite material showing one emoji (or short text), cached. */
export function iconMaterial(text: string, bg: string | null = 'rgba(255,255,255,0.92)'): THREE.SpriteMaterial {
  const key = `${text}|${bg}`;
  let m = iconCache.get(key);
  if (m) return m;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  if (bg) {
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(32, 30, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(24, 52);
    ctx.lineTo(32, 62);
    ctx.lineTo(38, 52);
    ctx.fill();
  }
  ctx.font = '32px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  m = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  iconCache.set(key, m);
  return m;
}

/** A sprite material from any 2D drawing (e.g. the player's avatar). */
export function drawnMaterial(size: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.SpriteMaterial {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map: tex, transparent: true });
}
