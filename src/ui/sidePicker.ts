import type { Side } from '../sim/world';

/** Opening screen: play as a god or a demon. */
export class SidePicker {
  private el = document.querySelector<HTMLDivElement>('#sidepicker')!;

  constructor(onPick: (side: Side) => void) {
    for (const btn of this.el.querySelectorAll<HTMLButtonElement>('[data-side]')) {
      btn.addEventListener('click', () => {
        this.el.hidden = true;
        onPick(btn.dataset.side as Side);
      });
    }
  }

  get isOpen(): boolean {
    return !this.el.hidden;
  }

  open(): void {
    this.el.hidden = false;
  }
}
