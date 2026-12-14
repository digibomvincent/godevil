import { pointAlong } from '../sim/path';
import { walkSpeedOf } from '../sim/systems/move';
import type { Point, Resident, World } from '../sim/world';
import { hash } from './style';

/**
 * Where to draw a resident on the map, in tile units (tile centre = +0.5), or null when
 * they are indoors. `alpha` (0–1) is how far we are into the next tick: walkers are drawn
 * further along their known path so movement is smooth between ticks.
 */
export function mapPosition(world: World, r: Resident, alpha: number): Point | null {
  const loc = r.location;
  if (loc.kind === 'street') {
    const step = r.action?.steps[0];
    if (step?.kind === 'walk') {
      const p = pointAlong(step.path, step.progress + alpha * walkSpeedOf(r));
      return { x: p.x + 0.5, y: p.y + 0.5 };
    }
    return { x: loc.x + 0.5, y: loc.y + 0.5 };
  }
  const b = world.buildings[loc.buildingId];
  if (b.type !== 'park') return null;
  // Park visitors stand at a stable spot inside the park, swaying a little.
  const f = b.footprint;
  const h = hash(r.id, b.id);
  const sway = Math.sin(world.time / 7 + (h % 13)) * 0.25;
  return {
    x: f.x + 0.8 + ((h % 1000) / 1000) * (f.w - 1.6) + sway,
    y: f.y + 0.8 + (((h >>> 10) % 1000) / 1000) * (f.h - 1.6),
  };
}
