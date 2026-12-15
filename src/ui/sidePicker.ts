import type { Side } from '../sim/world';
import { AUTO_SLOT, describeSave, saveStore } from './saveMenu';

/** Opening screen: play as a god or a demon, or pick up a saved city. */
export class SidePicker {
  private el = document.querySelector<HTMLDivElement>('#sidepicker')!;
  private resume = this.el.querySelector<HTMLDivElement>('.resume')!;
  private continueBtn = this.resume.querySelector<HTMLButtonElement>('.continue')!;

  constructor(onPick: (side: Side) => void, onContinue: () => void, onOpenSaves: () => void) {
    for (const btn of this.el.querySelectorAll<HTMLButtonElement>('[data-side]')) {
      btn.addEventListener('click', () => {
        this.el.hidden = true;
        onPick(btn.dataset.side as Side);
      });
    }
    this.continueBtn.addEventListener('click', () => onContinue());
    this.resume.querySelector('.opensaves')!.addEventListener('click', () => onOpenSaves());
  }

  get isOpen(): boolean {
    return !this.el.hidden;
  }

  open(): void {
    const auto = saveStore.read(AUTO_SLOT);
    this.continueBtn.hidden = !auto;
    if (auto) this.continueBtn.textContent = `▶ 繼續上次的城市（${describeSave(auto.summary)}）`;
    this.resume.hidden = false;
    this.el.hidden = false;
  }

  close(): void {
    this.el.hidden = true;
  }
}
