import {
  ACHIEVEMENTS, type AchievementTracker, MAX_RANK, TIERS, achievementPoints, achievementsFor, canExchange,
  pointsToNextRank, progressOf, rankName, rankOf,
} from '../meta/achievements';
import { drawAvatar } from '../render/avatar';
import { spellsFor } from '../sim/spells';
import type { Side, World } from '../sim/world';

const MEDAL = { bronze: '🥉', silver: '🥈', gold: '🥇' };

export interface AchievementsHooks {
  tracker(): AchievementTracker;
  world(): World;
  exchange(): void;
  toggled(open: boolean): void;
}

/** 🏆 panel: the player's look and rank, currency to exchange, and every achievement with its progress. */
export class AchievementsPanel {
  private el = document.querySelector<HTMLDivElement>('#achv')!;
  private canvas = this.el.querySelector<HTMLCanvasElement>('.big')!;
  private list = this.el.querySelector<HTMLUListElement>('.list')!;
  private exchangeBtn = this.el.querySelector<HTMLButtonElement>('.exchange')!;
  private side: Side = 'god';
  private lastRender = 0;

  constructor(private hooks: AchievementsHooks) {
    this.el.querySelector('.close')!.addEventListener('click', () => this.close());
    this.el.addEventListener('pointerdown', (e) => {
      if (e.target === this.el) this.close();
    });
    for (const btn of this.el.querySelectorAll<HTMLButtonElement>('.tabs button')) {
      btn.addEventListener('click', () => {
        this.side = btn.dataset.side as Side;
        this.render();
      });
    }
    this.exchangeBtn.addEventListener('click', () => {
      this.hooks.exchange();
      this.render();
    });
  }

  get isOpen(): boolean {
    return !this.el.hidden;
  }

  open(side: Side): void {
    this.side = side;
    this.el.hidden = false;
    this.render();
    this.hooks.toggled(true);
  }

  close(): void {
    if (this.el.hidden) return;
    this.el.hidden = true;
    this.hooks.toggled(false);
  }

  toggle(side: Side): void {
    if (this.isOpen) this.close();
    else this.open(side);
  }

  /** Animate the figure, and refresh progress now and then while open. */
  draw(nowMs: number): void {
    if (!this.isOpen) return;
    const sp = this.hooks.tracker().profile[this.side];
    const ctx = this.canvas.getContext('2d')!;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    drawAvatar(ctx, this.side, rankOf(this.side, sp), 180, 200, 290, nowMs / 1000);
    if (nowMs - this.lastRender > 500) this.render();
  }

  private render(): void {
    this.lastRender = performance.now();
    const side = this.side;
    const tracker = this.hooks.tracker();
    const world = this.hooks.world();
    const sp = tracker.profile[side];
    const rank = rankOf(side, sp);
    const pts = achievementPoints(side, sp);
    const toNext = pointsToNextRank(side, sp);
    const currency = ACHIEVEMENTS.currency[side];
    const playing = world.player.side === side;
    this.el.dataset.side = side;
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('.tabs button')) b.classList.toggle('on', b.dataset.side === side);

    this.el.querySelector('.title')!.textContent = `${side === 'god' ? '😇 神' : '😈 魔'} · 等級 ${rank}／${MAX_RANK} · 成就點數 ${pts}`;
    this.el.querySelector('.rankname')!.textContent = rankName(side, rank);
    const ranks = ACHIEVEMENTS.ranks[side];
    const lo = ranks[rank - 1].points;
    const hi = rank < MAX_RANK ? ranks[rank].points : lo;
    this.el.querySelector<HTMLDivElement>('.head .bar .fill')!.style.width = `${rank >= MAX_RANK ? 100 : ((pts - lo) / (hi - lo)) * 100}%`;
    this.el.querySelector('.next')!.textContent =
      toNext === null ? '已達最高等級' : `再 ${toNext} 點成就升為「${rankName(side, rank + 1)}」（銅 1、銀 2、金 4 點）`;
    const gated = spellsFor(side).filter((s) => (s.rank ?? 1) > 1);
    this.el.querySelector('.unlocks')!.textContent =
      '高級法術：' + gated.map((s) => `${(s.rank ?? 1) <= rank ? '✓' : '🔒'}${s.name}（等級 ${s.rank}）`).join('、');

    const { cost, power } = ACHIEVEMENTS.exchange;
    this.el.querySelector('.cur')!.textContent = `${currency}：${sp.currency}`;
    this.exchangeBtn.textContent = `用 ${cost} ${currency}換 ${power} 點力量`;
    this.exchangeBtn.disabled = !playing || !canExchange(tracker.profile, side) || world.player.power >= 100;
    this.exchangeBtn.title = playing ? '' : `現在扮演的是${world.player.side === 'god' ? '神' : '魔'}`;

    this.list.replaceChildren(
      ...achievementsFor(side).map((a) => {
        const li = document.createElement('li');
        const done = !!sp.unlocked[a.id];
        li.classList.toggle('done', done);
        const [have, need] = progressOf(tracker, world, side, a);
        const tier = TIERS[a.tier];
        const status = done
          ? `${new Date(sp.unlocked[a.id]).toLocaleDateString('zh-TW')} 達成`
          : `${have}／${need}${a.goal.type === 'hold' ? ' 小時' : ''} · +${tier.reward} ${currency}`;
        li.innerHTML = `<span class="medal">${MEDAL[a.tier]}</span><span class="name"></span><span class="prog"><span class="st"></span><div class="bar"><div class="fill" style="width:${(have / need) * 100}%"></div></div></span><span class="desc"></span>`;
        li.querySelector('.name')!.textContent = `${a.name}（${tier.name}）`;
        li.querySelector('.desc')!.textContent = a.desc;
        li.querySelector('.st')!.textContent = status;
        return li;
      }),
    );
  }
}
