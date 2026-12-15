import { type SaveSummary, deserialize, serialize, summarize } from '../sim/save';
import { SEASON_NAMES, WEEKDAY_NAMES, dayOf, formatClock, seasonOf, weekdayOf, yearOf } from '../sim/time';
import type { World } from '../sim/world';
import { SIDE_LABEL } from './hud';

const PREFIX = 'godevil.save.';
export const AUTO_SLOT = 'auto';
const SLOTS = [AUTO_SLOT, '1', '2', '3'];

interface Stored {
  summary: SaveSummary;
  data: string;
}

/** Save slots in this browser's localStorage, plus file export and import. */
export const saveStore = {
  read(slot: string): Stored | null {
    try {
      const raw = localStorage.getItem(PREFIX + slot);
      return raw ? (JSON.parse(raw) as Stored) : null;
    } catch {
      return null;
    }
  },
  /** Returns an error message, or null on success. */
  write(slot: string, world: World): string | null {
    const now = Date.now();
    const stored: Stored = { summary: summarize(world, now), data: serialize(world, now) };
    try {
      localStorage.setItem(PREFIX + slot, JSON.stringify(stored));
      return null;
    } catch {
      return '瀏覽器儲存空間不足，請刪除舊存檔或改用匯出檔案';
    }
  },
  remove(slot: string): void {
    localStorage.removeItem(PREFIX + slot);
  },
};

export function describeSave(s: SaveSummary): string {
  const t = s.time;
  const side = SIDE_LABEL[s.side];
  const year = yearOf(t) > 1 ? `第 ${yearOf(t)} 年 ` : '';
  return `${side.icon} ${side.name} · ${year}${SEASON_NAMES[seasonOf(t)]} 第 ${dayOf(t)} 天 ${WEEKDAY_NAMES[weekdayOf(t)]} ${formatClock(t)} · ${s.population} 人`;
}

function when(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export interface SaveMenuHooks {
  world(): World;
  /** Whether there is a game to save (false on the opening screen). */
  canSave(): boolean;
  load(world: World): void;
  message(text: string, kind: 'info' | 'warn'): void;
  /** Called when the menu opens or closes (the game pauses while it is open). */
  toggled(open: boolean): void;
}

/** 💾 menu: three manual slots, the autosave, and export/import of a JSON file. */
export class SaveMenu {
  private el = document.querySelector<HTMLDivElement>('#savemenu')!;
  private list = this.el.querySelector<HTMLDivElement>('.slots')!;
  private file = this.el.querySelector<HTMLInputElement>('input[type=file]')!;

  constructor(private hooks: SaveMenuHooks) {
    this.el.querySelector('.close')!.addEventListener('click', () => this.close());
    this.el.addEventListener('pointerdown', (e) => {
      if (e.target === this.el) this.close();
    });
    this.el.querySelector('.export')!.addEventListener('click', () => this.exportFile());
    this.file.addEventListener('change', () => void this.importFile());
  }

  get isOpen(): boolean {
    return !this.el.hidden;
  }

  open(): void {
    this.render();
    this.el.hidden = false;
    this.hooks.toggled(true);
  }

  close(): void {
    if (this.el.hidden) return;
    this.el.hidden = true;
    this.hooks.toggled(false);
  }

  autosave(world: World): void {
    const err = saveStore.write(AUTO_SLOT, world);
    if (err) this.hooks.message(`自動存檔失敗：${err}`, 'warn');
  }

  private render(): void {
    const canSave = this.hooks.canSave();
    this.el.querySelector<HTMLButtonElement>('.export')!.disabled = !canSave;
    this.list.replaceChildren(
      ...SLOTS.map((slot) => {
        const stored = saveStore.read(slot);
        const row = document.createElement('div');
        row.className = 'slot';
        const name = document.createElement('span');
        name.className = 'name';
        name.textContent = slot === AUTO_SLOT ? '自動存檔' : `存檔 ${slot}`;
        const info = document.createElement('span');
        info.className = 'info';
        info.textContent = stored ? describeSave(stored.summary) : '（空）';
        if (stored) {
          const time = document.createElement('small');
          time.textContent = `存於 ${when(stored.summary.savedAt)}`;
          info.append(time);
        }
        const buttons = document.createElement('span');
        buttons.className = 'buttons';
        if (slot !== AUTO_SLOT) {
          buttons.append(this.button('存檔', !canSave, () => this.saveTo(slot, !!stored)));
        }
        buttons.append(this.button('讀取', !stored, () => this.loadFrom(slot)));
        if (slot !== AUTO_SLOT && stored) {
          buttons.append(
            this.button('刪除', false, () => {
              if (!confirm(`刪除存檔 ${slot}？`)) return;
              saveStore.remove(slot);
              this.render();
            }),
          );
        }
        row.append(name, info, buttons);
        return row;
      }),
    );
  }

  private button(text: string, disabled: boolean, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = text;
    b.disabled = disabled;
    b.addEventListener('click', onClick);
    return b;
  }

  private saveTo(slot: string, overwrite: boolean): void {
    if (overwrite && !confirm(`覆蓋存檔 ${slot}？`)) return;
    const err = saveStore.write(slot, this.hooks.world());
    if (err) return this.hooks.message(err, 'warn');
    this.hooks.message(`已存到存檔 ${slot}`, 'info');
    this.render();
  }

  private loadFrom(slot: string): void {
    const stored = saveStore.read(slot);
    if (!stored) return;
    if (this.hooks.canSave() && !confirm('讀取存檔會取代目前的城市（沒存的進度會消失），確定嗎？')) return;
    this.apply(stored.data, slot === AUTO_SLOT ? '自動存檔' : `存檔 ${slot}`);
  }

  private apply(text: string, label: string): void {
    try {
      const { world } = deserialize(text);
      this.close();
      this.hooks.load(world);
      this.hooks.message(`已讀取${label}`, 'info');
    } catch (e) {
      this.hooks.message(`讀取失敗：${(e as Error).message}`, 'warn');
    }
  }

  private exportFile(): void {
    const world = this.hooks.world();
    const blob = new Blob([serialize(world, Date.now())], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `神魔之城-第${dayOf(world.time)}天.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  private async importFile(): Promise<void> {
    const f = this.file.files?.[0];
    this.file.value = '';
    if (!f) return;
    if (this.hooks.canSave() && !confirm('匯入存檔會取代目前的城市（沒存的進度會消失），確定嗎？')) return;
    this.apply(await f.text(), `「${f.name}」`);
  }
}
