import spellData from '../data/spells.json';
import type { ActionType, Side, StatPath } from './world';

export type SpellTarget = 'one' | 'two' | 'building' | 'city';

/** Spells and (later) random events share this effect format. */
export interface Spell {
  id: string;
  side: Side;
  name: string;
  tier: '小' | '中' | '大';
  cost: number;
  /** Game minutes before this spell can be cast again. */
  cooldown: number;
  target: SpellTarget;
  desc: string;
  /** Immediate stat changes on every target (or everyone, for city spells). */
  add?: Partial<Record<StatPath, number>>;
  /** Lingering effect put on each target. */
  modifier?: {
    duration: number;
    actionBias?: Partial<Record<ActionType, number>>;
    onWake?: Partial<Record<StatPath, number>>;
    walkSpeed?: number;
    workBoost?: number;
    promotionChance?: number;
    quarrel?: number;
  };
  /** Player rank needed to cast it (default 1). */
  rank?: number;
  /** Stat changes on everyone who sees the player appear (顯靈). */
  witness?: Partial<Record<StatPath, number>>;
  /** Money given to each target. */
  money?: number;
  /** Affinity change between the two targets. */
  relation?: number;
  /** Behaviour that needs code: see commands.ts. */
  special?: 'meet' | 'mishap' | 'rumor' | 'argue' | 'layoffs' | 'manifest' | 'fire' | 'typhoon' | 'healAll';
  feedback: string;
  event?: { drama: number; text: string };
}

export const SPELLS: Spell[] = spellData as Spell[];

export function spellById(id: string): Spell {
  const s = SPELLS.find((sp) => sp.id === id);
  if (!s) throw new Error(`Unknown spell ${id}`);
  return s;
}

export function spellsFor(side: Side): Spell[] {
  return SPELLS.filter((s) => s.side === side);
}
