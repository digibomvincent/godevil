/**
 * The player's own progress, outside any one city: achievements, the currency they earn,
 * and the rank that unlocks higher spells and changes how the player looks.
 * Pure logic (no DOM): storage lives in ui/profileStore.ts.
 */
import data from '../data/achievements.json';
import type { GameEvent, Side, World } from '../sim/world';

export type Tier = 'bronze' | 'silver' | 'gold';

export type Goal =
  /** Cast spells (any, or the listed ones) this many times. */
  | { type: 'cast'; spells?: string[]; count: number }
  /**
   * Events of these types. `touched`: an actor must have felt one of your spells in the last
   * three days. `distinct`: count different people (the event's first actor). `minActors`:
   * only events with at least this many people in them.
   */
  | { type: 'events'; events: string[]; touched?: boolean; distinct?: boolean; minActors?: number; count: number }
  /** The city's average mood stays at or above a level for this many game hours. */
  | { type: 'hold'; metric: 'hope' | 'anxiety' | 'happiness'; atLeast: number; hours: number };

export interface Achievement {
  id: string;
  name: string;
  tier: Tier;
  desc: string;
  goal: Goal;
}

export const ACHIEVEMENTS = data as unknown as Record<Side, Achievement[]> & {
  tiers: Record<Tier, { name: string; reward: number; points: number }>;
  ranks: Record<Side, { name: string; points: number }[]>;
  currency: Record<Side, string>;
  exchange: { cost: number; power: number };
};

export const TIERS = ACHIEVEMENTS.tiers;
export const MAX_RANK = 4;
/** How long a spell counts as "your influence" on someone. */
export const TOUCH_WINDOW = 3 * 1440;

export interface SideProfile {
  /** Achievement id → real time (ms) it was unlocked. */
  unlocked: Record<string, number>;
  /** Achievement id → progress so far (count goals). */
  progress: Record<string, number>;
  /** Achievement id → people already counted (`seed:residentId`), for distinct goals. */
  distinct: Record<string, string[]>;
  /** 信仰 or 魂 to spend. */
  currency: number;
  /** All currency ever earned. */
  earned: number;
}

export interface Profile {
  version: 1;
  god: SideProfile;
  demon: SideProfile;
}

export function newProfile(): Profile {
  const side = (): SideProfile => ({ unlocked: {}, progress: {}, distinct: {}, currency: 0, earned: 0 });
  return { version: 1, god: side(), demon: side() };
}

/** Fill in anything an older stored profile lacks. */
export function migrateProfile(p: Partial<Profile> | null | undefined): Profile {
  const fresh = newProfile();
  if (!p || typeof p !== 'object') return fresh;
  for (const side of ['god', 'demon'] as const) fresh[side] = { ...fresh[side], ...(p[side] ?? {}) };
  return fresh;
}

export function achievementsFor(side: Side): Achievement[] {
  return ACHIEVEMENTS[side];
}

export function achievementPoints(side: Side, sp: SideProfile): number {
  return achievementsFor(side).reduce((s, a) => s + (sp.unlocked[a.id] ? TIERS[a.tier].points : 0), 0);
}

/** 1..4. */
export function rankOf(side: Side, sp: SideProfile): number {
  const pts = achievementPoints(side, sp);
  let rank = 1;
  ACHIEVEMENTS.ranks[side].forEach((r, i) => {
    if (pts >= r.points) rank = i + 1;
  });
  return rank;
}

export function rankName(side: Side, rank: number): string {
  return ACHIEVEMENTS.ranks[side][Math.min(MAX_RANK, Math.max(1, rank)) - 1].name;
}

/** Points still needed for the next rank (null at the top). */
export function pointsToNextRank(side: Side, sp: SideProfile): number | null {
  const rank = rankOf(side, sp);
  if (rank >= MAX_RANK) return null;
  return ACHIEVEMENTS.ranks[side][rank].points - achievementPoints(side, sp);
}

export interface Unlock {
  side: Side;
  achievement: Achievement;
  reward: number;
  /** Set when this unlock lifted the player to a new rank. */
  newRank: number | null;
}

/** Average of one mood across the city. */
export function cityAverage(world: World, metric: 'hope' | 'anxiety' | 'happiness'): number {
  const people = Object.values(world.residents);
  if (people.length === 0) return 0;
  return people.reduce((s, r) => s + r.mood[metric], 0) / people.length;
}

/**
 * Watches one city for the player's achievements. Call `begin` whenever a city starts or is
 * loaded (older events are not counted again), `onCast` after each successful spell, and
 * `update` as the city runs.
 */
export class AchievementTracker {
  private cursor = 0;
  private holdSince: Record<string, number> = {};
  private lastTime = -1;

  constructor(public profile: Profile) {}

  begin(world: World): void {
    this.cursor = world.events.length;
    this.holdSince = {};
    this.lastTime = -1;
  }

  /** How long a hold goal has held so far, in game minutes (0 if not holding). */
  heldFor(world: World, id: string): number {
    const since = this.holdSince[id];
    return since === undefined ? 0 : world.time - since;
  }

  onCast(world: World, spellId: string, now: number): Unlock[] {
    const side = world.player.side;
    const out: Unlock[] = [];
    for (const a of this.open(side)) {
      if (a.goal.type !== 'cast' || (a.goal.spells && !a.goal.spells.includes(spellId))) continue;
      this.bump(side, a, 1, now, out);
    }
    return out;
  }

  update(world: World, now: number): Unlock[] {
    const side = world.player.side;
    const out: Unlock[] = [];
    while (this.cursor < world.events.length) this.onEvent(world, world.events[this.cursor++], now, out);
    if (world.time !== this.lastTime) {
      this.lastTime = world.time;
      for (const a of this.open(side)) {
        if (a.goal.type !== 'hold') continue;
        if (cityAverage(world, a.goal.metric) >= a.goal.atLeast) {
          this.holdSince[a.id] ??= world.time;
          if (world.time - this.holdSince[a.id] >= a.goal.hours * 60) this.grant(side, a, now, out);
        } else {
          delete this.holdSince[a.id];
        }
      }
    }
    return out;
  }

  private onEvent(world: World, e: GameEvent, now: number, out: Unlock[]): void {
    const side = world.player.side;
    for (const a of this.open(side)) {
      const g = a.goal;
      if (g.type !== 'events' || !g.events.includes(e.type)) continue;
      if (g.minActors && e.actors.length < g.minActors) continue;
      if (g.touched && !e.actors.some((id) => touchedAt(world, id, e.time))) continue;
      if (g.distinct) {
        const who = `${world.seed}:${e.actors[0]}`;
        const seen = (this.profile[side].distinct[a.id] ??= []);
        if (!e.actors[0] || seen.includes(who)) continue;
        seen.push(who);
      }
      this.bump(side, a, 1, now, out);
    }
  }

  private open(side: Side): Achievement[] {
    return achievementsFor(side).filter((a) => !this.profile[side].unlocked[a.id]);
  }

  private bump(side: Side, a: Achievement, n: number, now: number, out: Unlock[]): void {
    const sp = this.profile[side];
    sp.progress[a.id] = (sp.progress[a.id] ?? 0) + n;
    if (a.goal.type !== 'hold' && sp.progress[a.id] >= a.goal.count) this.grant(side, a, now, out);
  }

  private grant(side: Side, a: Achievement, now: number, out: Unlock[]): void {
    const sp = this.profile[side];
    if (sp.unlocked[a.id]) return;
    const before = rankOf(side, sp);
    const reward = TIERS[a.tier].reward;
    sp.unlocked[a.id] = now;
    sp.currency += reward;
    sp.earned += reward;
    delete sp.distinct[a.id];
    const after = rankOf(side, sp);
    out.push({ side, achievement: a, reward, newRank: after > before ? after : null });
  }
}

function touchedAt(world: World, id: string, time: number): boolean {
  const t = world.player.touched[id];
  return t !== undefined && t <= time && time - t <= TOUCH_WINDOW;
}

/** Progress toward an achievement as [done, needed] (hold goals in game hours). */
export function progressOf(tracker: AchievementTracker, world: World, side: Side, a: Achievement): [number, number] {
  const sp = tracker.profile[side];
  if (sp.unlocked[a.id]) return [1, 1];
  if (a.goal.type === 'hold') {
    const held = side === world.player.side ? tracker.heldFor(world, a.id) / 60 : 0;
    return [Math.min(a.goal.hours, Math.floor(held * 10) / 10), a.goal.hours];
  }
  return [Math.min(a.goal.count, sp.progress[a.id] ?? 0), a.goal.count];
}

/** Spend currency on power points. Returns false if there is not enough to spend. */
export function canExchange(profile: Profile, side: Side): boolean {
  return profile[side].currency >= ACHIEVEMENTS.exchange.cost;
}
