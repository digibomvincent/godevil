/** The 3D view's floor picker for the building whose walls are lowered. */
import type { World } from '../sim/world';

export class FloorBar {
  private el = document.querySelector<HTMLDivElement>('#floorbar')!;
  private name = this.el.querySelector<HTMLSpanElement>('.name')!;
  private level = this.el.querySelector<HTMLSpanElement>('.level')!;
  private up = this.el.querySelector<HTMLButtonElement>('.up')!;
  private down = this.el.querySelector<HTMLButtonElement>('.down')!;
  private key = '';

  constructor(onStep: (delta: number) => void, onClose: () => void) {
    this.up.addEventListener('click', () => onStep(1));
    this.down.addEventListener('click', () => onStep(-1));
    this.el.querySelector('.close')!.addEventListener('click', onClose);
  }

  update(world: World, buildingId: string | null, level: number): void {
    const key = `${buildingId}|${level}`;
    if (key === this.key) return;
    this.key = key;
    this.el.hidden = !buildingId;
    if (!buildingId) return;
    const b = world.buildings[buildingId];
    const floors = b.floors.map((f) => f.level);
    this.name.textContent = b.name;
    this.level.textContent = `${level}F / ${floors.length}`;
    this.down.disabled = level <= floors[0];
    this.up.disabled = level >= floors[floors.length - 1];
  }
}
