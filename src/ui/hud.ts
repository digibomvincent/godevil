import { POWER_MAX, powerRate } from '../sim/systems/power';
import { dayOf, formatClock, hourOf } from '../sim/time';
import type { World } from '../sim/world';

export const SPEEDS = [0, 1, 4, 16] as const;
export type Speed = (typeof SPEEDS)[number];

export const SIDE_LABEL = { god: { icon: '😇', name: '神', source: '希望' }, demon: { icon: '😈', name: '魔', source: '焦慮與慾望' } };

/** Top bar: clock, power meter and speed buttons. */
export class Hud {
  private clock = document.querySelector<HTMLSpanElement>('#clock')!;
  private buttons = [...document.querySelectorAll<HTMLButtonElement>('#speed button')];
  private power = document.querySelector<HTMLDivElement>('#power')!;
  private side = this.power.querySelector<HTMLSpanElement>('.side')!;
  private fill = this.power.querySelector<HTMLDivElement>('.fill')!;
  private value = this.power.querySelector<HTMLSpanElement>('.value')!;
  private rate = this.power.querySelector<HTMLSpanElement>('.rate')!;

  constructor(onSpeed: (speed: Speed) => void) {
    for (const btn of this.buttons) {
      btn.addEventListener('click', () => onSpeed(Number(btn.dataset.speed) as Speed));
    }
  }

  update(world: World, speed: Speed): void {
    const h = hourOf(world.time);
    const icon = h >= 6 && h < 18 ? '☀️' : '🌙';
    this.clock.textContent = `${icon} 第 ${dayOf(world.time)} 天 ${formatClock(world.time)}`;
    for (const btn of this.buttons) btn.classList.toggle('active', Number(btn.dataset.speed) === speed);

    const p = world.player;
    const label = SIDE_LABEL[p.side];
    this.power.dataset.side = p.side;
    this.side.textContent = `${label.icon} ${label.name}`;
    this.fill.style.width = `${(p.power / POWER_MAX) * 100}%`;
    this.value.textContent = String(Math.floor(p.power));
    const rate = powerRate(world);
    this.rate.textContent = `+${rate.toFixed(1)}/時`;
    this.power.title = `力量來自居民的${label.source}：超過門檻的居民每小時為你產生點數。目前每遊戲小時 +${rate.toFixed(2)} 點。`;
  }
}
