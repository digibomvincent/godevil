import { formatMinutes } from '../sim/commands';
import { spellById } from '../sim/spells';
import { POWER_THRESHOLD } from '../sim/systems/power';
import type { Mood, Needs, Resident, World } from '../sim/world';
import { describeActivity, describeJob } from './describe';

const NEED_LABELS: [keyof Needs, string][] = [
  ['hunger', '飽足'],
  ['energy', '精力'],
  ['social', '社交'],
  ['safety', '安全感'],
  ['fun', '娛樂'],
];

const MOOD_LABELS: [keyof Mood, string][] = [
  ['happiness', '心情'],
  ['stress', '壓力'],
  ['hope', '希望'],
  ['anxiety', '焦慮'],
  ['desire', '慾望'],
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
  private moodFills = new Map<keyof Mood, HTMLDivElement>();
  private moods = this.el.querySelector<HTMLDivElement>('.moods')!;
  private spells = this.el.querySelector<HTMLDivElement>('.spells')!;

  constructor(onClose: () => void, onLock: () => void) {
    for (const [key, label] of NEED_LABELS) {
      const row = document.createElement('div');
      row.className = 'need';
      row.innerHTML = `<span>${label}</span><div class="bar"><div class="fill"></div></div>`;
      this.bars.append(row);
      this.fills.set(key, row.querySelector('.fill')!);
    }
    for (const [key, label] of MOOD_LABELS) {
      const row = document.createElement('div');
      row.className = 'need';
      row.innerHTML = `<span>${label}</span><div class="bar"><div class="fill"></div><div class="mark"></div></div>`;
      this.moods.append(row);
      this.moodFills.set(key, row.querySelector('.fill')!);
      const mark = row.querySelector<HTMLDivElement>('.mark')!;
      mark.style.left = `${POWER_THRESHOLD}%`;
      if (key === 'happiness' || key === 'stress') mark.hidden = true;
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
    const side = world.player.side;
    for (const [key] of MOOD_LABELS) {
      const v = r.mood[key];
      const fill = this.moodFills.get(key)!;
      fill.style.width = `${v}%`;
      const feeds =
        v > POWER_THRESHOLD && ((side === 'god' && key === 'hope') || (side === 'demon' && (key === 'anxiety' || key === 'desire')));
      fill.style.background = key === 'hope' ? '#e8c14a' : key === 'anxiety' || key === 'desire' ? '#a463e0' : '#7d8db0';
      fill.classList.toggle('feeds', feeds);
    }
    const active = r.modifiers.filter((m) => m.side);
    this.spells.hidden = active.length === 0;
    this.spells.replaceChildren(
      ...active.map((m) => {
        const chip = document.createElement('span');
        chip.className = `chip ${m.side}`;
        const pending = m.onWake ? '（醒來生效）' : m.workBoost ? '（下次上班）' : m.walkSpeed ? '（下一趟路）' : '';
        chip.textContent = `${spellById(m.source).name}${pending} · ${formatMinutes(m.expiresAt - world.time)}`;
        return chip;
      }),
    );
    this.extra.textContent = `存款 $${Math.round(r.money)}`;
    this.history.textContent = r.history.length === 0 ? '人生紀錄：還沒有大事發生' : `人生紀錄：${r.history.length} 筆`;
    this.lockBtn.hidden = cameraLocked;
  }

  hide(): void {
    this.el.hidden = true;
  }
}
