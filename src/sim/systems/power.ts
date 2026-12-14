import type { Resident, World } from '../world';

/** Mood level above which a resident feeds their side. */
export const POWER_THRESHOLD = 50;
export const POWER_MAX = 100;
/** Points per game hour from one resident at full intensity (mood 100). */
const RATE_PER_HOUR = 0.5;

/** How strongly one resident feeds the player's side right now (0–1). */
export function contribution(world: World, r: Resident): number {
  const m = r.mood;
  const level = world.player.side === 'god' ? m.hope : Math.max(m.anxiety, m.desire);
  return Math.max(0, level - POWER_THRESHOLD) / (100 - POWER_THRESHOLD);
}

/** Current regeneration in points per game hour. */
export function powerRate(world: World): number {
  let units = 0;
  for (const r of Object.values(world.residents)) units += contribution(world, r);
  return units * RATE_PER_HOUR;
}

/** One game minute of regeneration. */
export function regenPower(world: World): void {
  const p = world.player;
  p.power = Math.min(POWER_MAX, p.power + powerRate(world) / 60);
}
