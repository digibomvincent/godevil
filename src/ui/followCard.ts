import type { Needs, Resident, World } from '../sim/world';
import { describeActivity, describeJob } from './describe';

const NEED_LABELS: [keyof Needs, string][] = [
  ['hunger', '飽足'],
  ['energy', '精力'],
  ['social', '社交'],
  ['safety', '安全感'],
  ['fun', '娛樂'],
];

/** Info card for the resident being followed. */
export class FollowCard {
  private el = document.querySelector<HTMLDivElement>('#follow')!;
  private name = this.el.querySelector<HTMLHeadingElement>('.name')!;
  private sub = this.el.querySelector<HTMLParagraphElement>('.sub')!;
  private status = this.el.querySelector<HTMLParagraphElement>('.status')!;
  private bars = this.el.querySelector<HTMLDivElement>('.needs')!;
  private extra = this.el.querySelector<HTMLParagraphElement>('.extra')!;
  private history = this.el.querySelector<HTMLParagraphElement>('.history')!;
  private lockBtn = this.el.querySelector<HTMLButtonElement>('.lock')!;
  private fills = new Map<keyof Needs, HTMLDivElement>();

  constructor(onClose: () => void, onLock: () => void) {
    for (const [key, label] of NEED_LABELS) {
      const row = document.createElement('div');
      row.className = 'need';
      row.innerHTML = `<span>${label}</span><div class="bar"><div class="fill"></div></div>`;
      this.bars.append(row);
      this.fills.set(key, row.querySelector('.fill')!);
    }
    this.el.querySelector('.close')!.addEventListener('click', onClose);
    this.lockBtn.addEventListener('click', onLock);
  }

  show(world: World, r: Resident, cameraLocked: boolean): void {
    this.el.hidden = false;
    this.name.textContent = r.name;
    this.sub.textContent = `${r.age} 歲 · ${describeJob(world, r)}`;
    this.status.textContent = describeActivity(world, r);
    for (const [key] of NEED_LABELS) {
      const v = r.needs[key];
      const fill = this.fills.get(key)!;
      fill.style.width = `${v}%`;
      fill.style.background = v < 25 ? '#e5533d' : v < 50 ? '#f0b429' : '#35c46a';
    }
    this.extra.textContent = `存款 $${Math.round(r.money)} · 心情 ${Math.round(r.mood.happiness)} · 壓力 ${Math.round(r.mood.stress)}`;
    this.history.textContent = r.history.length === 0 ? '人生紀錄：還沒有大事發生' : `人生紀錄：${r.history.length} 筆`;
    this.lockBtn.hidden = cameraLocked;
  }

  hide(): void {
    this.el.hidden = true;
  }
}
