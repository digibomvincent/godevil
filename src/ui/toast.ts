/** Brief messages stacked at the bottom-right. */
export class Toasts {
  private el = document.querySelector<HTMLDivElement>('#toasts')!;

  show(text: string, kind: 'info' | 'warn' | 'god' | 'demon' = 'info', ms = 4000): void {
    const t = document.createElement('div');
    t.className = `toast ${kind}`;
    t.textContent = text;
    this.el.append(t);
    while (this.el.children.length > 5) this.el.firstElementChild!.remove();
    setTimeout(() => t.classList.add('out'), ms);
    setTimeout(() => t.remove(), ms + 400);
  }
}
