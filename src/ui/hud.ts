import { dayOf, formatClock, hourOf } from '../sim/time';
import type { World } from '../sim/world';

export const SPEEDS = [0, 1, 4, 16] as const;
export type Speed = (typeof SPEEDS)[number];

/** Top bar: clock and speed buttons. */
export class Hud {
  private clock = document.querySelector<HTMLSpanElement>('#clock')!;
  private buttons = [...document.querySelectorAll<HTMLButtonElement>('#speed button')];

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
  }
}
