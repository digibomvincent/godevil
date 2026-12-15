import { DRAMA_CHRONICLE, DRAMA_RECORD } from '../sim/events';
import { dayOf, formatClock } from '../sim/time';
import type { GameEvent, World } from '../sim/world';

/** Most entries kept in the list (older ones stay in the world, just not shown). */
const MAX_SHOWN = 200;

export function stamp(time: number): string {
  return `第 ${dayOf(time)} 天 ${formatClock(time)}`;
}

/** The city chronicle: a timeline of what has happened, newest first. Click to go there. */
export class ChronicleView {
  private el = document.querySelector<HTMLElement>('#chronicle')!;
  private list = this.el.querySelector<HTMLOListElement>('ol')!;
  private bigOnly = this.el.querySelector<HTMLInputElement>('.bigonly')!;
  private count = this.el.querySelector<HTMLSpanElement>('.count')!;
  private shownFor = -1;
  private events: GameEvent[] = [];

  constructor(onPick: (e: GameEvent) => void, onToggle: () => void) {
    this.bigOnly.addEventListener('change', () => (this.shownFor = -1));
    this.el.querySelector('.collapse')!.addEventListener('click', () => {
      this.toggle();
      onToggle();
    });
    this.list.addEventListener('click', (e) => {
      const li = (e.target as HTMLElement).closest<HTMLLIElement>('li[data-i]');
      if (li) onPick(this.events[Number(li.dataset.i)]);
    });
  }

  get collapsed(): boolean {
    return this.el.classList.contains('collapsed');
  }

  toggle(): void {
    this.el.classList.toggle('collapsed');
  }

  /** Height the panel takes from the bottom of the screen (for laying out other panels). */
  get height(): number {
    return this.el.offsetHeight;
  }

  reset(): void {
    this.shownFor = -1;
  }

  update(world: World): void {
    if (world.events.length === this.shownFor) return;
    this.shownFor = world.events.length;
    const min = this.bigOnly.checked ? DRAMA_CHRONICLE : DRAMA_RECORD;
    this.events = [];
    for (let i = world.events.length - 1; i >= 0 && this.events.length < MAX_SHOWN; i--) {
      if (world.events[i].drama >= min) this.events.push(world.events[i]);
    }
    const big = world.events.filter((e) => e.drama >= DRAMA_CHRONICLE).length;
    this.count.textContent = `${big} 件大事`;
    this.count.title = `${big} 件大事（戲劇分數 7+）· 共 ${world.events.length} 筆紀錄`;
    if (this.events.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'empty';
      empty.textContent = this.bigOnly.checked ? '城裡還沒有大事發生。' : '城裡還很平靜……';
      this.list.replaceChildren(empty);
      return;
    }
    this.list.replaceChildren(
      ...this.events.map((e, i) => {
        const li = document.createElement('li');
        li.dataset.i = String(i);
        if (e.drama >= DRAMA_CHRONICLE) li.className = 'big';
        if (e.type.startsWith('spell:')) li.classList.add(world.player.side);
        const time = document.createElement('time');
        time.textContent = stamp(e.time);
        const text = document.createElement('span');
        text.textContent = e.text;
        li.append(time, text);
        li.title = e.actors.length > 0 || e.where ? '點一下前往' : '';
        return li;
      }),
    );
  }
}
