import { rankName } from '../meta/achievements';
import { drawAvatar } from '../render/avatar';
import { INCIDENTS, activeIncidents } from '../sim/systems/incidents';
import { POWER_MAX, powerRate } from '../sim/systems/power';
import { SEASON_NAMES, WEEKDAY_NAMES, dayOf, daylight, formatClock, hourOf, seasonOf, weekdayOf, yearOf } from '../sim/time';
import type { World } from '../sim/world';

export const SPEEDS = [0, 1, 4, 16] as const;
export type Speed = (typeof SPEEDS)[number];

export const SIDE_LABEL = { god: { icon: '😇', name: '神', source: '希望' }, demon: { icon: '😈', name: '魔', source: '焦慮與慾望' } };

/** Top bar: clock, power meter and speed buttons. */
export class Hud {
  private clock = document.querySelector<HTMLSpanElement>('#clock')!;
  private alerts = document.querySelector<HTMLDivElement>('#alerts')!;
  private alertKey = '';
  private buttons = [...document.querySelectorAll<HTMLButtonElement>('#speed button')];
  private power = document.querySelector<HTMLDivElement>('#power')!;
  private side = this.power.querySelector<HTMLSpanElement>('.side')!;
  private fill = this.power.querySelector<HTMLDivElement>('.fill')!;
  private value = this.power.querySelector<HTMLSpanElement>('.value')!;
  private rate = this.power.querySelector<HTMLSpanElement>('.rate')!;
  private avatar = this.power.querySelector<HTMLCanvasElement>('.avatar')!;

  constructor(onSpeed: (speed: Speed) => void, onMe: () => void) {
    this.power.querySelector('.me')!.addEventListener('click', () => onMe());
    for (const btn of this.buttons) {
      btn.addEventListener('click', () => onSpeed(Number(btn.dataset.speed) as Speed));
    }
  }

  update(world: World, speed: Speed): void {
    const h = hourOf(world.time);
    const [rise, set] = daylight(world.time);
    const icon = h >= rise && h < set ? '☀️' : '🌙';
    const t = world.time;
    this.clock.textContent = `${icon} ${SEASON_NAMES[seasonOf(t)]} · 第 ${dayOf(t)} 天 ${WEEKDAY_NAMES[weekdayOf(t)]} ${formatClock(t)}`;
    this.clock.title = `第 ${yearOf(t)} 年${SEASON_NAMES[seasonOf(t)]}季（每季 7 天、一年 28 天，每過一年居民長一歲）`;
    for (const btn of this.buttons) btn.classList.toggle('active', Number(btn.dataset.speed) === speed);
    this.updateAlerts(world);

    const p = world.player;
    const label = SIDE_LABEL[p.side];
    this.power.dataset.side = p.side;
    this.side.textContent = rankName(p.side, p.rank);
    const ctx = this.avatar.getContext('2d')!;
    ctx.clearRect(0, 0, this.avatar.width, this.avatar.height);
    drawAvatar(ctx, p.side, p.rank, 32, 34, 60, performance.now() / 1000);
    this.fill.style.width = `${(p.power / POWER_MAX) * 100}%`;
    this.value.textContent = String(Math.floor(p.power));
    const rate = powerRate(world);
    this.rate.textContent = `+${rate.toFixed(1)}/時`;
    this.power.title = `力量來自居民的${label.source}：超過門檻的居民每小時為你產生點數。目前每遊戲小時 +${rate.toFixed(2)} 點。`;
  }

  /** Chips for incidents going on now, e.g. 🔥 火災 · 咖啡店 (hover for when it ends). */
  private updateAlerts(world: World): void {
    const list = activeIncidents(world);
    const key = list.map((i) => i.id).join(',');
    if (key === this.alertKey) return;
    this.alertKey = key;
    this.alerts.replaceChildren(
      ...list.map((i) => {
        const chip = document.createElement('span');
        const cfg = INCIDENTS[i.type];
        const where = i.type === 'fire' ? ` · ${world.buildings[i.buildingIds[0]]?.name ?? ''}` : '';
        chip.className = i.type;
        chip.textContent = `${cfg.icon} ${cfg.name}${where}`;
        chip.title = `預計 ${formatClock(i.until)}（第 ${dayOf(i.until)} 天）結束`;
        return chip;
      }),
    );
    this.alerts.hidden = list.length === 0;
  }
}
