import { DRAMA_CHRONICLE } from '../sim/events';
import type { GameEvent, Id, World } from '../sim/world';

/** Real milliseconds the camera stays on an event / on a resident before moving on. */
export const EVENT_HOLD_MS = 10_000;
export const RESIDENT_HOLD_MS = 15_000;
/** Real milliseconds of player inactivity before the director takes the camera back. */
export const IDLE_RESUME_MS = 30_000;
/** Only events this recent (game minutes) are worth flying to. */
const FRESH_MINUTES = 6 * 60;

export type Focus =
  | { kind: 'event'; event: GameEvent }
  | { kind: 'resident'; id: Id; reason: string };

/**
 * Director mode: points the camera at whatever is most interesting, so the city is worth
 * watching hands-off. Fresh high-drama events come first; between them it follows someone
 * whose life has been eventful lately. Any player input pauses it for a while.
 * Holds no DOM: main.ts turns each new Focus into camera moves.
 */
export class Director {
  enabled = false;
  focus: Focus | null = null;
  private pausedUntil = 0;
  private holdUntil = 0;
  /** Index in world.events of the newest event already shown. */
  private seen = -1;

  constructor(private random: () => number = Math.random) {}

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.focus = null;
    this.pausedUntil = 0;
    this.holdUntil = 0;
  }

  /** New city: forget what was shown. */
  reset(): void {
    this.seen = -1;
    this.focus = null;
    this.holdUntil = 0;
  }

  /** The player did something: hand the camera back to them for a while. */
  interrupt(now: number): void {
    if (!this.enabled) return;
    this.pausedUntil = now + IDLE_RESUME_MS;
    this.focus = null;
    this.holdUntil = 0;
  }

  /** Milliseconds until the director resumes (0 when active or off). */
  pausedFor(now: number): number {
    return this.enabled ? Math.max(0, this.pausedUntil - now) : 0;
  }

  /** Call every frame; returns a focus only when the camera should move to something new. */
  update(world: World, now: number): Focus | null {
    if (!this.enabled || now < this.pausedUntil) return null;
    const fresh = this.freshEvent(world);
    const onEvent = this.focus?.kind === 'event' && now < this.holdUntil;
    if (fresh && !onEvent) {
      this.seen = fresh.index;
      this.focus = { kind: 'event', event: fresh.event };
      this.holdUntil = now + EVENT_HOLD_MS;
      return this.focus;
    }
    if (now < this.holdUntil) return null;
    const current = this.focus?.kind === 'resident' ? this.focus.id : null;
    const pick = pickResident(world, current, this.random);
    if (!pick) return null;
    this.focus = { kind: 'resident', ...pick };
    this.holdUntil = now + RESIDENT_HOLD_MS;
    return this.focus;
  }

  /** The newest high-drama event not shown yet, if it is still fresh. */
  private freshEvent(world: World): { event: GameEvent; index: number } | null {
    for (let i = world.events.length - 1; i > this.seen; i--) {
      const e = world.events[i];
      if (e.time < world.time - FRESH_MINUTES) break;
      if (e.drama >= DRAMA_CHRONICLE) return { event: e, index: i };
    }
    return null;
  }
}

/**
 * Someone whose life has had ups and downs lately (recent, dramatic events weigh most),
 * picked at random among the top few; failing that, anyone who is up and about.
 */
export function pickResident(world: World, exclude: Id | null, random: () => number): { id: Id; reason: string } | null {
  const byId = new Map(world.events.map((e) => [e.id, e]));
  const scored: { id: Id; score: number; reason: string }[] = [];
  for (const r of Object.values(world.residents)) {
    if (r.id === exclude) continue;
    let score = 0;
    let reason = '';
    for (let i = r.history.length - 1; i >= 0 && i >= r.history.length - 6; i--) {
      const e = byId.get(r.history[i]);
      if (!e) continue;
      const age = world.time - e.time;
      if (age > 1440) break;
      score += e.drama * (1 - age / 1440);
      reason ||= e.text;
    }
    const m = r.moment;
    if (m && m.until > world.time && m.kind !== 'chat') score += 4;
    if (score > 0) scored.push({ id: r.id, score, reason: reason || '正在經歷一些事' });
  }
  if (scored.length > 0) {
    scored.sort((a, b) => b.score - a.score);
    const top = scored.slice(0, 3);
    return pickFrom(top, random);
  }
  const awake = Object.values(world.residents).filter(
    (r) => r.id !== exclude && r.action && !(r.action.type === 'sleep' && r.action.startedAt >= 0),
  );
  const pool = awake.length > 0 ? awake : Object.values(world.residents).filter((r) => r.id !== exclude);
  if (pool.length === 0) return null;
  const r = pool[Math.floor(random() * pool.length)];
  return { id: r.id, reason: '看看城裡的日常' };
}

function pickFrom<T extends { id: Id; reason: string }>(list: T[], random: () => number): { id: Id; reason: string } {
  const p = list[Math.min(list.length - 1, Math.floor(random() * list.length))];
  return { id: p.id, reason: p.reason };
}
