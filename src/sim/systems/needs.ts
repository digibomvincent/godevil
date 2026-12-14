import { ACTIONS } from '../actions';
import { jobOf, shiftMinutes } from '../jobs';
import { hourOf, inHours } from '../time';
import { type Needs, type Resident, type World, clamp } from '../world';

/** Passive drain per minute while awake. */
const DECAY: Needs = { hunger: 0.12, energy: 0.05, social: 0.04, safety: 0, fun: 0.05 };

/** Drain needs, apply what the current action gives, pay wages, nudge mood. One game minute. */
export function updateNeeds(world: World, r: Resident): void {
  const a = r.action;
  const doing = a && a.startedAt >= 0 ? a.type : null;
  const asleep = doing === 'sleep';
  const n = r.needs;

  n.hunger -= DECAY.hunger * (asleep ? 0.35 : 1);
  n.energy -= asleep ? 0 : DECAY.energy;
  n.social -= DECAY.social * (asleep ? 0.2 : 1);
  n.fun -= DECAY.fun * (asleep ? 0.2 : 1);

  const atHome = r.location.kind === 'building' && r.location.buildingId === r.homeBuildingId;
  const night = inHours(hourOf(world.time), 21, 6);
  if (atHome) n.safety += 0.2;
  else if (r.location.kind === 'street' && night) n.safety -= 0.03;

  if (doing) {
    for (const [k, v] of Object.entries(ACTIONS[doing].perMinute) as [keyof Needs, number][]) n[k] += v;
    if (doing === 'work') {
      const job = jobOf(r.jobId);
      r.money += job.wage / Math.max(1, shiftMinutes(job));
    }
  }

  for (const k of Object.keys(n) as (keyof Needs)[]) n[k] = clamp(n[k]);

  // Mood: light-touch for now; spells will hook in here in M2.
  const m = r.mood;
  const lowest = Math.min(n.hunger, n.energy, n.social, n.fun);
  const avg = (n.hunger + n.energy + n.social + n.fun + n.safety) / 5;
  if (doing === 'work') m.stress += 0.04;
  if (lowest < 20) m.stress += 0.08;
  if (doing === 'sleep' || doing === 'relax' || doing === 'stroll' || doing === 'socialize') m.stress -= 0.06;
  m.happiness += (avg - m.stress * 0.3 - m.happiness) * 0.01;
  m.anxiety += ((r.money < 300 ? 70 : 20) - m.anxiety) * 0.004;
  m.hope += (m.happiness - m.hope) * 0.002;
  for (const k of Object.keys(m) as (keyof typeof m)[]) m[k] = clamp(m[k]);
}

/** Midnight: rent out, allowances in. */
export function dailyEconomy(world: World): void {
  for (const r of Object.values(world.residents)) {
    r.money += jobOf(r.jobId).daily;
    r.money -= 40;
  }
}
