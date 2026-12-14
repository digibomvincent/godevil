import { hash } from '../style';
import { type Ctx, circle, rect, rrect } from './draw';
import type { RoomPlan, Spot, SpotKind } from './rooms';

/** Outdoor park scene: trees, benches, a lamp and a fountain. */
export function planPark(id: string, x0: number, x1: number, floorY: number, dark: number, t: number): RoomPlan {
  const w = x1 - x0;
  const spots: Partial<Record<SpotKind, Spot[]>> = {};
  const add = (k: SpotKind, s: Spot) => (spots[k] ??= []).push(s);
  const benches = [x0 + w * 0.18, x0 + w * 0.68];
  const fountain = x0 + w * 0.45;

  for (const bx of benches) {
    add('sit', { x: bx - 6, y: floorY, pose: 'sit', facing: 1 });
    add('social', { x: bx - 6, y: floorY, pose: 'sit', facing: 1 });
    add('social', { x: bx + 10, y: floorY, pose: 'sit', facing: -1 });
    add('sit', { x: bx + 10, y: floorY, pose: 'sit', facing: -1 });
  }
  for (let i = 0; i < 6; i++) {
    const x = x0 + 30 + ((w - 60) * i) / 5;
    add('walk', { x, y: floorY, pose: 'walk', facing: i % 2 ? -1 : 1, pace: 28 });
    add('social', { x: x + (i % 2 ? -5 : 5), y: floorY, pose: 'stand', facing: i % 2 ? -1 : 1 });
    add('stand', { x, y: floorY, pose: 'stand', facing: i % 2 ? -1 : 1 });
  }

  const tree = (c: Ctx, x: number, scale: number, shadeIdx: number) => {
    const greens = [['#2f6b38', '#3b7d44', '#4a8f50'], ['#3c7d45', '#4b9254', '#5ea766']][shadeIdx];
    rect(c, x - 3 * scale, floorY - 34 * scale, 6 * scale, 34 * scale, '#6b4a33');
    circle(c, x, floorY - 48 * scale, 18 * scale, greens[0]);
    circle(c, x - 12 * scale, floorY - 38 * scale, 13 * scale, greens[1]);
    circle(c, x + 12 * scale, floorY - 40 * scale, 14 * scale, greens[2]);
  };

  return {
    spots,
    open: true,
    window: null,
    back: (c) => {
      // Back row of trees and a hedge.
      for (let i = 0; i < Math.ceil(w / 40) + 1; i++) {
        const s = hash(id, 'tree', i);
        tree(c, x0 + i * 40 + (s % 14), 0.8 + (s % 5) / 20, 0);
      }
      rect(c, x0, floorY - 10, w, 10, '#3e7e46');
      // Path.
      rect(c, x0, floorY - 2, w, 4, '#d8c9a5');
      // Fountain.
      rrect(c, fountain - 22, floorY - 10, 44, 10, 3, '#a9b4bd');
      rect(c, fountain - 2, floorY - 26, 4, 16, '#a9b4bd');
      for (let i = 0; i < 6; i++) {
        const p = (t * 0.9 + i / 6) % 1;
        const dir = i % 2 ? 1 : -1;
        circle(c, fountain + dir * p * 16, floorY - 26 - Math.sin(p * Math.PI) * 10 + p * 14, 1.4, 'rgba(180,220,255,0.9)');
      }
      // Lamp.
      const lx = x0 + w * 0.88;
      rect(c, lx, floorY - 56, 2.5, 56, '#3b3f46');
      rrect(c, lx - 3, floorY - 62, 9, 7, 2, dark > 0.1 ? '#ffe6a8' : '#9aa0a8');
      // Benches (backrest + seat).
      for (const bx of benches) {
        rect(c, bx - 14, floorY - 26, 30, 3, '#8a5a3a');
        rect(c, bx - 14, floorY - 20, 30, 3, '#8a5a3a');
        rect(c, bx - 14, floorY - 14, 30, 3, '#9b6a46');
        rect(c, bx - 12, floorY - 11, 2, 11, '#4a4a4a');
        rect(c, bx + 12, floorY - 11, 2, 11, '#4a4a4a');
      }
    },
    front: (c) => {
      // A couple of bushes in front.
      for (let i = 0; i < 3; i++) {
        const s = hash(id, 'bush', i);
        const bx = x0 + 20 + ((s % 1000) / 1000) * (w - 40);
        circle(c, bx, floorY + 3, 7, '#356f3c');
        circle(c, bx + 8, floorY + 4, 6, '#3e7e46');
      }
      if (dark > 0.1) {
        const lx = x0 + w * 0.88;
        const g = c.createRadialGradient(lx + 1, floorY - 58, 2, lx + 1, floorY - 30, 70);
        g.addColorStop(0, `rgba(255,220,150,${dark * 0.7})`);
        g.addColorStop(1, 'rgba(255,220,150,0)');
        c.fillStyle = g;
        c.fillRect(lx - 70, floorY - 90, 140, 110);
      }
    },
  };
}
