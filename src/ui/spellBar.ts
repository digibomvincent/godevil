import { castBlocker, formatMinutes } from '../sim/commands';
import { type Spell, spellsFor } from '../sim/spells';
import type { Side, World } from '../sim/world';

/** Keyboard keys for the spells, in bar order. */
export const SPELL_KEYS = ['4', '5', '6', '7', '8', '9', '0'];

/** Bottom bar with the player's spells (the higher ones locked until the rank allows). */
export class SpellBar {
  private el = document.querySelector<HTMLDivElement>('#spellbar')!;
  private tip = document.querySelector<HTMLDivElement>('#spelltip')!;
  private side: Side | null = null;
  private buttons = new Map<string, HTMLButtonElement>();
  private spells: Spell[] = [];

  constructor(private onPick: (spellId: string) => void) {}

  update(world: World, activeId: string | null): void {
    if (this.side !== world.player.side) this.build(world.player.side);
    for (const spell of this.spells) {
      const btn = this.buttons.get(spell.id)!;
      const blocker = castBlocker(world, spell.id);
      btn.classList.toggle('blocked', blocker !== null);
      btn.classList.toggle('active', spell.id === activeId);
      btn.classList.toggle('locked', (spell.rank ?? 1) > world.player.rank);
      const cd = (world.player.cooldowns[spell.id] ?? 0) - world.time;
      const cdEl = btn.querySelector<HTMLSpanElement>('.cd')!;
      cdEl.hidden = cd <= 0;
      if (cd > 0) cdEl.textContent = formatMinutes(cd);
      btn.dataset.blocker = blocker ?? '';
    }
  }

  private build(side: Side): void {
    this.side = side;
    this.el.dataset.side = side;
    this.el.replaceChildren();
    this.buttons.clear();
    this.spells = spellsFor(side);
    this.spells.forEach((spell, i) => {
      const btn = document.createElement('button');
      btn.className = `spell tier-${spell.tier}`;
      btn.innerHTML = `
        <span class="key">${SPELL_KEYS[i] ?? ''}</span>
        <span class="tier">${spell.rank && spell.rank > 1 ? `Lv${spell.rank}` : spell.tier}</span>
        <span class="name">${spell.name}</span>
        <span class="cost">${spell.cost}</span>
        <span class="cd" hidden></span>`;
      btn.addEventListener('click', () => this.onPick(spell.id));
      btn.addEventListener('mouseenter', () => this.showTip(spell, btn));
      btn.addEventListener('mouseleave', () => (this.tip.hidden = true));
      this.el.append(btn);
      this.buttons.set(spell.id, btn);
    });
  }

  private showTip(spell: Spell, btn: HTMLButtonElement): void {
    const target = { one: '一位居民', two: '兩位居民', building: '一棟大樓', city: '全城' }[spell.target];
    const blocker = btn.dataset.blocker;
    this.tip.innerHTML = `<b>${spell.name}</b><span class="meta">${spell.tier} · ${spell.cost} 點 · 目標：${target} · 冷卻 ${formatMinutes(spell.cooldown)}</span><p>${spell.desc}</p>${blocker ? `<p class="why">${blocker}</p>` : ''}`;
    this.tip.hidden = false;
    const r = btn.getBoundingClientRect();
    this.tip.style.left = `${r.left + r.width / 2}px`;
    this.tip.style.bottom = `${innerHeight - r.top + 8}px`;
  }

  /** Spell id by its position (0-based), for keyboard shortcuts. */
  spellAt(i: number): string | undefined {
    return this.spells[i]?.id;
  }
}
