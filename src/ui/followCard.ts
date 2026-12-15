import { formatMinutes } from '../sim/commands';
import { spellById } from '../sim/spells';
import { POWER_THRESHOLD } from '../sim/systems/power';
import type { Mood, Needs, Resident, Tie, World } from '../sim/world';
import { stamp } from './chronicle';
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

const TIE_LABEL: Record<Tie, { icon: string; name: string; order: number }> = {
  spouse: { icon: '💍', name: '配偶', order: 0 },
  partner: { icon: '❤️', name: '戀人', order: 1 },
  family: { icon: '🏠', name: '家人', order: 2 },
  friend: { icon: '😊', name: '朋友', order: 3 },
  enemy: { icon: '😠', name: '仇人', order: 4 },
  ex: { icon: '💔', name: '前任', order: 5 },
};
/** People listed on the card; the rest are summed up. */
const MAX_PEOPLE = 6;
const MAX_LIFE = 5;

/** Info card for the resident being followed. */
export class FollowCard {
  private el = document.querySelector<HTMLDivElement>('#follow')!;
  private name = this.el.querySelector<HTMLHeadingElement>('.name')!;
  private sub = this.el.querySelector<HTMLParagraphElement>('.sub')!;
  private status = this.el.querySelector<HTMLParagraphElement>('.status')!;
  private bars = this.el.querySelector<HTMLDivElement>('.needs')!;
  private extra = this.el.querySelector<HTMLParagraphElement>('.extra')!;
  private people = this.el.querySelector<HTMLDivElement>('.people')!;
  private life = this.el.querySelector<HTMLOListElement>('.life')!;
  private lifeTitle = this.el.querySelector<HTMLParagraphElement>('.life-title')!;
  /** Last rendered markup of the lists, so clicks are not lost to needless re-renders. */
  private peopleKey = '';
  private lifeKey = '';
  private lockBtn = this.el.querySelector<HTMLButtonElement>('.lock')!;
  private fills = new Map<keyof Needs, HTMLDivElement>();
  private moodFills = new Map<keyof Mood, HTMLDivElement>();
  private moods = this.el.querySelector<HTMLDivElement>('.moods')!;
  private spells = this.el.querySelector<HTMLDivElement>('.spells')!;

  constructor(onClose: () => void, onLock: () => void, onPerson: (id: string) => void) {
    this.people.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-id]');
      if (btn) onPerson(btn.dataset.id!);
    });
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
    this.showPeople(world, r);
    this.showLife(world, r);
    this.lockBtn.hidden = cameraLocked;
  }

  private showPeople(world: World, r: Resident): void {
    const ties = Object.entries(r.ties)
      .map(([id, tie]) => ({ id, tie, rel: r.relations[id] ?? 0 }))
      .filter((p) => world.residents[p.id])
      .sort((a, b) => TIE_LABEL[a.tie].order - TIE_LABEL[b.tie].order || Math.abs(b.rel) - Math.abs(a.rel));
    const met = Object.keys(r.relations).length;
    const shown = ties.slice(0, MAX_PEOPLE);
    const more = ties.length - shown.length;
    const rows = shown.map(
      (p) =>
        `<button data-id="${p.id}" title="跟隨${world.residents[p.id].name}">${TIE_LABEL[p.tie].icon} ${world.residents[p.id].name}</button>` +
        `<span>${TIE_LABEL[p.tie].name} · ${p.rel > 0 ? '+' : ''}${Math.round(p.rel)}</span>`,
    );
    const html =
      rows.join('') +
      `<p class="met">${more > 0 ? `還有 ${more} 段關係 · ` : ''}${met === 0 ? '還沒認識任何人' : `認識 ${met} 人`}</p>`;
    if (html === this.peopleKey) return;
    this.peopleKey = html;
    this.people.innerHTML = html;
  }

  private showLife(world: World, r: Resident): void {
    const key = `${r.id}:${r.history.length}`;
    if (key === this.lifeKey) return;
    this.lifeKey = key;
    this.lifeTitle.textContent = `人生紀錄${r.history.length > 0 ? `（${r.history.length} 筆）` : ''}`;
    const byId = new Map(world.events.map((e) => [e.id, e]));
    const recent = r.history.slice(-MAX_LIFE).reverse().map((id) => byId.get(id)!).filter(Boolean);
    if (recent.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = '還沒有大事發生';
      this.life.replaceChildren(li);
      return;
    }
    this.life.replaceChildren(
      ...recent.map((e) => {
        const li = document.createElement('li');
        if (e.drama >= 7) li.className = 'big';
        li.innerHTML = `<time></time><span></span>`;
        li.querySelector('time')!.textContent = stamp(e.time);
        li.querySelector('span')!.textContent = e.text;
        return li;
      }),
    );
  }

  hide(): void {
    this.el.hidden = true;
  }
}
