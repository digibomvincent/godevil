/** World units are tiles; TILE_PX is how many screen pixels one tile spans at zoom 1. */
export const TILE_PX = 16;
export const MIN_ZOOM = 0.3;
export const MAX_ZOOM = 6;

export class Camera {
  /** World point (in tiles) at the centre of the screen. */
  x = 0;
  y = 0;
  zoom = 1;
  viewW = 1;
  viewH = 1;

  get scale(): number {
    return TILE_PX * this.zoom;
  }

  resize(w: number, h: number): void {
    this.viewW = w;
    this.viewH = h;
  }

  worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return {
      x: (wx - this.x) * this.scale + this.viewW / 2,
      y: (wy - this.y) * this.scale + this.viewH / 2,
    };
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return {
      x: (sx - this.viewW / 2) / this.scale + this.x,
      y: (sy - this.viewH / 2) / this.scale + this.y,
    };
  }

  /** Move by a screen-space drag delta. */
  panBy(dxPx: number, dyPx: number): void {
    this.x -= dxPx / this.scale;
    this.y -= dyPx / this.scale;
  }

  /** Zoom by a factor while keeping the world point under (sx, sy) fixed. */
  zoomAt(factor: number, sx: number, sy: number): void {
    const before = this.screenToWorld(sx, sy);
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * factor));
    const after = this.screenToWorld(sx, sy);
    this.x += before.x - after.x;
    this.y += before.y - after.y;
  }

  /** Centre on a w×h world area and pick a zoom that fits it. */
  fit(w: number, h: number, padding = 0.92): void {
    this.x = w / 2;
    this.y = h / 2;
    const z = Math.min(this.viewW / (w * TILE_PX), this.viewH / (h * TILE_PX)) * padding;
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
  }

  /** Keep the centre inside the given world bounds. */
  clampTo(w: number, h: number): void {
    this.x = Math.min(w, Math.max(0, this.x));
    this.y = Math.min(h, Math.max(0, this.y));
  }
}
