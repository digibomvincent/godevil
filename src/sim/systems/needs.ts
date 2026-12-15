import { ACTIONS } from '../actions';
import { jobOf, shiftMinutes } from '../jobs';
import { hourOf, inHours } from '../time';
import { type ActionType, type Mood, type Needs, type Resident, type World, clamp } from '../world';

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
      let boost = 1;
      for (const mod of r.modifiers) if (mod.workBoost) boost = Math.max(boost, mod.workBoost);
      r.money += (job.wage * r.wageFactor * boost) / Math.max(1, shiftMinutes(job));
    }
  }

  updateHealth(world, r, doing);
  for (const k of Object.keys(n) as (keyof Needs)[]) n[k] = clamp(n[k]);

  updateMood(r, doing);
  r.modifiers = r.modifiers.filter((m) => m.expiresAt > world.time);
}

/** Illness wears people down; rest heals slowly, a hospital with a doctor on duty much faster. */
function updateHealth(world: World, r: Resident, doing: ActionType | null): void {
  let gain = 0.003;
  if (doing === 'heal') {
    const loc = r.location;
    const b = loc.kind === 'building' ? world.buildings[loc.buildingId] : null;
    if (b?.type === 'hospital') gain = doctorOnDuty(world, b.id) ? 0.2 : 0.1;
    else gain = 0.045;
  } else if (doing === 'sleep') gain = 0.012;
  r.health = clamp(r.health + gain);
  if (r.health < 50) {
    r.needs.energy -= 0.03;
    r.mood.anxiety = clamp(r.mood.anxiety + 0.01);
  }
}

function doctorOnDuty(world: World, buildingId: string): boolean {
  for (const d of Object.values(world.residents)) {
    if (d.jobId !== 'doctor' || d.action?.type !== 'work' || d.action.startedAt < 0) continue;
    if (d.location.kind === 'building' && d.location.buildingId === buildingId) return true;
  }
  return false;
}

/** Midnight: rent out, allowances in. */
export function dailyEconomy(world: World): void {
  for (const r of Object.values(world.residents)) {
    r.money += jobOf(r.jobId).daily;
    // Children and students live on their family's rent.
    if (r.jobId !== 'child' && r.jobId !== 'student') r.money -= 40;
  }
}

/**
 * Mood drifts toward targets set by needs, money and personality.
 * - Hope is low by default and jumps when life gets better for someone who was struggling
 *   (relief, gratitude). A comfortable city stops hoping, which starves gods.
 * - Anxiety tracks money worries and stress; desire tracks personality and boredom.
 */
function updateMood(r: Resident, doing: ActionType | null): void {
  const n = r.needs;
  const m = r.mood;
  const lowest = Math.min(n.hunger, n.energy, n.social, n.fun);
  const avg = (n.hunger + n.energy + n.social + n.fun + n.safety) / 5;

  if (doing === 'work') m.stress += 0.04;
  if (lowest < 20) m.stress += 0.08;
  if (doing === 'sleep' || doing === 'relax' || doing === 'stroll' || doing === 'socialize') m.stress -= 0.06;
  if (doing === 'exercise') m.stress -= 0.12;

  const before = m.happiness;
  m.happiness += (avg - m.stress * 0.3 - m.happiness) * 0.01;
  const lift = m.happiness - before;
  const struggling = m.stress > 35 || before < 55;
  if (lift > 0 && struggling) m.hope += lift * 2.5;
  const ties = Object.values(r.ties);
  const loved = ties.includes('partner') || ties.includes('spouse') ? 6 : 0;
  m.hope += (36 + r.traits.faith * 22 + loved - m.hope) * 0.0015;

  const unemployed = r.jobId === 'unemployed' && r.age < 65;
  const anxietyTarget =
    10 + (r.money < 300 ? 45 : r.money < 1000 ? 20 : 0) + m.stress * 0.4 + (unemployed ? 15 : 0) +
    Math.min(12, ties.filter((t) => t === 'enemy').length * 4);
  m.anxiety += (anxietyTarget - m.anxiety) * 0.004;

  const desireTarget = 33 + r.traits.desire * 28 + (n.fun < 30 ? 15 : 0);
  m.desire += (desireTarget - m.desire) * 0.003;

  for (const k of Object.keys(m) as (keyof Mood)[]) m[k] = clamp(m[k]);
}
