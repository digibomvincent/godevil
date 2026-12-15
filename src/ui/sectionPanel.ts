import { FLOOR_H, type FigureMark, drawSection, floorTop, sectionHeight } from '../render/sectionView';
import { Effects, TextStack, drawBurst, drawFloatText } from '../render/fx';
import type { Building, World } from '../sim/world';

const TYPE_LABEL: Record<string, string> = {
  apartment: '住宅',
  office: '辦公',
  shop: '商店',
  restaurant: '餐飲',
  hospital: '醫療',
  police: '治安',
  park: '公園',
  school: '教育',
  gym: '運動',
  bar: '夜生活',
};

/** Slide-out panel showing one building's cutaway. */
export class SectionPanel {
  readonly el = document.querySelector<HTMLElement>('#section')!;
  private title = this.el.querySelector<HTMLHeadingElement>('h2')!;
  private sub = this.el.querySelector<HTMLParagraphElement>('.sub')!;
  private scroller = this.el.querySelector<HTMLDivElement>('.scroll')!;
  private canvas = this.el.querySelector<HTMLCanvasElement>('canvas')!;
  private ctx = this.canvas.getContext('2d')!;
  private marks: FigureMark[] = [];
  buildingId: string | null = null;

  constructor(onClose: () => void, onPick: (residentId: string) => void, onResize: () => void) {
    this.el.querySelector('.close')!.addEventListener('click', onClose);
    this.canvas.addEventListener('click', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const hit = this.marks.find((m) => Math.hypot(m.x - x, m.y - y) <= m.r);
      if (hit) onPick(hit.id);
    });

    // Drag the left edge to resize (desktop).
    const handle = this.el.querySelector<HTMLDivElement>('.handle')!;
    handle.addEventListener('pointerdown', (e) => {
      handle.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => {
        const w = Math.min(innerWidth * 0.8, Math.max(280, innerWidth - ev.clientX));
        this.el.style.width = `${w}px`;
        onResize();
      };
      const up = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
    });
  }

  get isOpen(): boolean {
    return this.buildingId !== null;
  }

  /** Width the panel covers on the right of the screen (0 on mobile, where it sits at the bottom). */
  get coverWidth(): number {
    return this.isOpen && !isMobile() ? this.el.getBoundingClientRect().width : 0;
  }

  get coverHeight(): number {
    return this.isOpen && isMobile() ? this.el.getBoundingClientRect().height : 0;
  }

  open(b: Building): void {
    const changed = this.buildingId !== b.id;
    this.buildingId = b.id;
    this.el.hidden = false;
    this.title.textContent = b.name;
    if (changed) {
      this.resizeCanvas(b);
      // Start at street level.
      this.scroller.scrollTop = this.scroller.scrollHeight;
    }
  }

  close(): void {
    this.buildingId = null;
    this.el.hidden = true;
  }

  /** Scroll so a floor is visible. */
  reveal(b: Building, level: number): void {
    const { zoom, pad } = this.geometry(b);
    const top = floorTop(b, level) * zoom + pad;
    const view = this.scroller;
    if (top < view.scrollTop || top + FLOOR_H * zoom > view.scrollTop + view.clientHeight) {
      view.scrollTop = top - view.clientHeight / 2 + (FLOOR_H * zoom) / 2;
    }
  }

  draw(world: World, selectedId: string | null, fx: Effects, targetIds: string[]): void {
    if (!this.buildingId) return;
    const b = world.buildings[this.buildingId];
    if (
      this.canvas.width !== Math.round(this.scroller.clientWidth * devicePixelRatio) ||
      this.canvas.height !== Math.round(this.contentHeight(b) * devicePixelRatio)
    ) {
      this.resizeCanvas(b);
    }
    const people = Object.values(world.residents).filter(
      (r) => r.location.kind === 'building' && r.location.buildingId === b.id,
    ).length;
    const floors = b.type === 'park' ? '' : `${b.floors.length} 層 · `;
    this.sub.textContent = `${TYPE_LABEL[b.type]} · ${floors}現在 ${people} 人`;
    const { zoom, pad } = this.geometry(b);
    const top = (this.scroller.scrollTop - pad) / zoom;
    this.ctx.setTransform(devicePixelRatio * zoom, 0, 0, devicePixelRatio * zoom, 0, 0);
    this.marks = drawSection(
      this.ctx, world, b, this.scroller.clientWidth / zoom, selectedId,
      top - FLOOR_H, top + this.scroller.clientHeight / zoom + FLOOR_H, performance.now() / 1000, pad / zoom,
    ).map((m) => ({ id: m.id, x: m.x * zoom, y: m.y * zoom, r: m.r * zoom }));

    // Spell feedback and target rings over the cutaway, in CSS pixels.
    this.ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    const now = performance.now() / 1000;
    const stack = new TextStack();
    for (const f of fx.list) {
      const m = f.residentId && this.marks.find((mk) => mk.id === f.residentId);
      if (!m) continue;
      if (!Effects.started(f, now)) continue;
      const p = Effects.progress(f, now);
      if (f.kind === 'burst') drawBurst(this.ctx, m.x, m.y - 10, f.side, p, 1.2);
      else if (f.kind === 'text') drawFloatText(this.ctx, m.x, stack.place(m.x, m.y - (f.residentId === selectedId ? 86 : 30)), f.text ?? '', f.side, p);
    }
    for (const id of targetIds) {
      const m = this.marks.find((mk) => mk.id === id);
      if (!m) continue;
      this.ctx.strokeStyle = world.player.side === 'god' ? '#ffd75e' : '#b04dff';
      this.ctx.lineWidth = 2.5;
      this.ctx.setLineDash([4, 3]);
      this.ctx.beginPath();
      this.ctx.arc(m.x, m.y - 6, 22, 0, Math.PI * 2);
      this.ctx.stroke();
      this.ctx.setLineDash([]);
    }
  }

  /**
   * Short buildings are drawn larger (up to 1.7×) so they fill the panel; any height still
   * left over becomes sky above the building, so the street always sits at the bottom.
   */
  private geometry(b: Building): { zoom: number; pad: number } {
    const h = sectionHeight(b);
    const viewH = this.scroller.clientHeight;
    const zoom = Math.max(1, Math.min(1.7, viewH / h, this.scroller.clientWidth / 300));
    return { zoom, pad: Math.max(0, viewH - h * zoom) };
  }

  private contentHeight(b: Building): number {
    const { zoom, pad } = this.geometry(b);
    return Math.round(sectionHeight(b) * zoom + pad);
  }

  private resizeCanvas(b: Building): void {
    const w = this.scroller.clientWidth;
    const h = this.contentHeight(b);
    this.canvas.width = Math.round(w * devicePixelRatio);
    this.canvas.height = Math.round(h * devicePixelRatio);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
  }
}

export function isMobile(): boolean {
  return innerWidth <= 700;
}
