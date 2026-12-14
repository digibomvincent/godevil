import { describe, expect, it } from 'vitest';
import { Camera, MAX_ZOOM, MIN_ZOOM } from '../src/render/camera';

function cam(): Camera {
  const c = new Camera();
  c.resize(800, 600);
  c.x = 25;
  c.y = 25;
  return c;
}

describe('Camera', () => {
  it('screenToWorld inverts worldToScreen', () => {
    const c = cam();
    c.zoom = 2.3;
    const s = c.worldToScreen(10.5, 33.25);
    const w = c.screenToWorld(s.x, s.y);
    expect(w.x).toBeCloseTo(10.5);
    expect(w.y).toBeCloseTo(33.25);
  });

  it('keeps the point under the cursor fixed while zooming', () => {
    const c = cam();
    const before = c.screenToWorld(100, 450);
    c.zoomAt(1.7, 100, 450);
    const after = c.screenToWorld(100, 450);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('clamps zoom', () => {
    const c = cam();
    c.zoomAt(1000, 0, 0);
    expect(c.zoom).toBe(MAX_ZOOM);
    c.zoomAt(1e-6, 0, 0);
    expect(c.zoom).toBe(MIN_ZOOM);
  });

  it('pans opposite to the drag in world space', () => {
    const c = cam();
    c.panBy(32, 0);
    expect(c.x).toBeLessThan(25);
  });
});
