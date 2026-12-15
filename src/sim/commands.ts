import { ACTIONS, type Option } from './actions';
import { JOBS } from './jobs';
import { Rng } from './rng';
import { type Spell, spellById } from './spells';
import { plan } from './systems/decide';
import { hourOf } from './time';
import {
  type Id, type Resident, type Side, type StatPath, type World, addStat,
} from './world';
import { logEvent } from './events';
import { clampRel, quarrel } from './systems/social';
import { POWER_MAX } from './systems/power';
import { incidentAt, startIncident, typhoonNow } from './systems/incidents';

/** Minutes the same resident is shielded from further spells after being targeted. */
export const TARGET_COOLDOWN = 60;

/** Something to show the player: a floating text on a resident (or the whole city). */
export interface Feedback {
  residentId: Id | null;
  text: string;
}

export type CastResult = { ok: true; feedback: Feedback[] } | { ok: false; reason: string };

export function chooseSide(world: World, side: Side): void {
  world.player.side = side;
  world.player.cooldowns = {};
}

/** Add power points from outside the city (achievement rewards exchanged by the player). Returns what was added. */
export function grantPower(world: World, amount: number): number {
  const p = world.player;
  const added = Math.max(0, Math.min(amount, POWER_MAX - p.power));
  p.power += added;
  return added;
}

/** Why a spell cannot be cast right now (null if it can). Targets are checked when given. */
export function castBlocker(world: World, spellId: string, targets?: Id[]): string | null {
  const spell = spellById(spellId);
  const p = world.player;
  if (spell.side !== p.side) return '不是你陣營的法術';
  if ((spell.rank ?? 1) > (p.rank ?? 1)) return `等級 ${spell.rank} 才能使用（目前等級 ${p.rank ?? 1}）`;
  if (spell.special === 'typhoon' && typhoonNow(world)) return '颱風已經在肆虐了';
  if (p.power < spell.cost) return `點數不足（需要 ${spell.cost}）`;
  const cd = p.cooldowns[spell.id] ?? 0;
  if (cd > world.time) return `冷卻中，還要 ${formatMinutes(cd - world.time)}`;
  if (!targets) return null;
  if (spell.target === 'building') {
    const b = targets.length === 1 ? world.buildings[targets[0]] : undefined;
    if (!b) return '需要選一棟大樓';
    if (spell.special === 'fire' && b.type === 'park') return '公園燒不起來';
    if (spell.special === 'fire' && incidentAt(world, b.id, 'fire')) return '這棟樓已經在燒了';
    if (spell.special !== 'fire' && occupants(world, b.id).length === 0) return '這棟樓現在沒有人';
    return null;
  }
  const need = spell.target === 'one' ? 1 : spell.target === 'two' ? 2 : 0;
  if (targets.length !== need) return need === 2 ? '需要選兩位居民' : '需要選一位居民';
  if (need === 2 && targets[0] === targets[1]) return '要選兩位不同的居民';
  for (const id of targets) {
    if (!world.residents[id]) return '找不到這位居民';
    const until = p.cooldowns[`target:${id}`] ?? 0;
    if (until > world.time) return `${world.residents[id].name}剛被施過法，${formatMinutes(until - world.time)}後才能再施`;
  }
  return null;
}

/** Cast a spell. Changes only numbers and chances; residents still decide for themselves. */
export function castSpell(world: World, spellId: string, targets: Id[]): CastResult {
  const blocker = castBlocker(world, spellId, targets);
  if (blocker) return { ok: false, reason: blocker };
  const spell = spellById(spellId);
  const rng = new Rng(world.rngState);
  const p = world.player;
  p.power -= spell.cost;
  p.cooldowns[spell.id] = world.time + spell.cooldown;
  const affected =
    spell.target === 'city'
      ? Object.values(world.residents)
      : spell.target === 'building'
        ? occupants(world, targets[0])
        : targets.map((id) => world.residents[id]);
  if (spell.target !== 'building') for (const id of targets) p.cooldowns[`target:${id}`] = world.time + TARGET_COOLDOWN;
  // Remember whom the player has touched, so achievements can credit what happens to them next.
  if (spell.target !== 'city') for (const r of affected) p.touched[r.id] = world.time;
  const feedback: Feedback[] = [];
  for (const r of affected) {
    for (const [k, v] of Object.entries(spell.add ?? {}) as [StatPath, number][]) addStat(r, k, v);
    if (spell.money) r.money += spell.money;
    if (spell.modifier) {
      const { duration, ...rest } = spell.modifier;
      r.modifiers.push({ source: spell.id, side: spell.side, expiresAt: world.time + duration, ...rest });
    }
  }
  if (spell.target === 'city' || affected.length === 0) feedback.push({ residentId: null, text: spell.feedback });
  else for (const r of affected) feedback.push({ residentId: r.id, text: spell.feedback });

  if (spell.relation && affected.length === 2) {
    const [a, b] = affected;
    a.relations[b.id] = clampRel((a.relations[b.id] ?? 0) + spell.relation);
    b.relations[a.id] = clampRel((b.relations[a.id] ?? 0) + spell.relation);
  }

  const building = spell.target === 'building' ? world.buildings[targets[0]] : null;
  const vars: Record<string, string> = { a: affected[0]?.name ?? '', b: affected[1]?.name ?? '', place: building?.name ?? '' };
  const actors = runSpecial(world, spell, affected, targets, rng, feedback, vars) ?? (spell.target === 'city' ? [] : affected);

  if (spell.event) {
    const where = building
      ? { kind: 'building' as const, buildingId: building.id, floor: building.floors[0].level, roomId: building.floors[0].rooms[0].id }
      : actors[0]?.location ?? null;
    logEvent(world, {
      type: `spell:${spell.id}`,
      drama: spell.event.drama,
      actors: actors.map((r) => r.id),
      where,
      text: spell.event.text.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? ''),
    });
  }
  world.rngState = rng.getState();
  return { ok: true, feedback };
}

/** Everyone inside a building right now. */
function occupants(world: World, buildingId: Id): Resident[] {
  return Object.values(world.residents).filter((r) => r.location.kind === 'building' && r.location.buildingId === buildingId);
}

/** Who sees something happen to `r`: the same room, or close by on the street. */
export function witnessesOf(world: World, r: Resident): Resident[] {
  const loc = r.location;
  return Object.values(world.residents).filter((o) => {
    if (o === r) return false;
    const l = o.location;
    if (loc.kind === 'building') return l.kind === 'building' && l.roomId === loc.roomId;
    return l.kind === 'street' && Math.abs(l.x - loc.x) + Math.abs(l.y - loc.y) <= 4;
  });
}

/** Minutes an apparition stays visible. */
export const APPARITION_MINUTES = 30;

/** Code-driven effects. Returns the residents the event is about, when that differs from the targets. */
function runSpecial(
  world: World, spell: Spell, affected: Resident[], targets: Id[], rng: Rng, feedback: Feedback[], vars: Record<string, string>,
): Resident[] | void {
  switch (spell.special) {
    case 'manifest': {
      const r = affected[0];
      const seen = witnessesOf(world, r);
      for (const w of [r, ...seen]) {
        for (const [k, v] of Object.entries(spell.witness ?? {}) as [StatPath, number][]) addStat(w, k, v);
        w.moment = { kind: spell.side === 'god' ? 'love' : 'fight', withId: null, until: world.time + APPARITION_MINUTES };
      }
      for (const w of seen) feedback.push({ residentId: w.id, text: spell.side === 'god' ? '看見了神' : '看見了惡魔' });
      world.apparitions.push({
        id: `a${world.nextId++}`, side: spell.side, rank: world.player.rank, residentId: r.id,
        where: { ...r.location }, start: world.time, until: world.time + APPARITION_MINUTES,
      });
      vars.c = String(seen.length + 1);
      vars.place = r.location.kind === 'building' ? world.buildings[r.location.buildingId].name : '街頭';
      return [r, ...seen];
    }
    case 'fire': {
      startIncident(world, rng, 'fire', targets[0]);
      return;
    }
    case 'typhoon': {
      startIncident(world, rng, 'typhoon');
      return;
    }
    case 'healAll': {
      for (const r of affected) r.health = 100;
      return;
    }
    case 'meet': {
      // Send both to the same open park or restaurant, nearest to the two of them.
      const [a, b] = affected;
      const place = meetingPlace(world, a, b);
      if (!place) return;
      vars.place = place.label;
      a.action = plan(world, a, { ...place.option });
      // Same room for both, so they really do meet.
      b.action = plan(world, b, { ...place.option, roomId: a.action.roomId });
      a.lastDecision = b.lastDecision = world.time;
      return;
    }
    case 'mishap': {
      const r = affected[0];
      const roll = rng.int(0, 2);
      const [what, loss] = [['手機摔壞了', 80], ['錢包掉了', 60], ['咖啡打翻在身上', 10]][roll] as [string, number];
      r.money -= loss;
      feedback.push({ residentId: r.id, text: loss > 10 ? `${what} −$${loss}` : what });
      return;
    }
    case 'rumor': {
      const r = affected[0];
      for (const other of Object.values(world.residents)) {
        if (other.relations[r.id] !== undefined) other.relations[r.id] = clampRel(other.relations[r.id] - 10);
        if (r.relations[other.id] !== undefined) r.relations[other.id] = clampRel(r.relations[other.id] - 10);
      }
      return;
    }
    case 'argue': {
      const [a, b] = affected;
      const together =
        a.location.kind === 'building' && b.location.kind === 'building' && a.location.buildingId === b.location.buildingId;
      if (together) {
        quarrel(world, a, b, rng, 5);
        for (const r of affected) feedback.push({ residentId: r.id, text: '吵起來了！' });
      }
      return;
    }
    case 'layoffs': {
      let laid = 0;
      for (const r of affected) {
        if (r.money > 1000) r.money = Math.round(r.money * 0.9);
        if ((r.jobId === 'office_worker' || r.jobId === 'clerk') && rng.next() < 0.2) {
          r.jobId = JOBS.unemployed.id;
          r.workplaceId = null;
          addStat(r, 'mood.anxiety', 20);
          addStat(r, 'mood.happiness', -15);
          feedback.push({ residentId: r.id, text: '被裁員了' });
          logEvent(world, { type: 'fired', drama: 6, actors: [r.id], where: r.location, text: `${r.name}在股災中失業` });
          laid++;
        }
      }
      if (laid === 0) feedback.push({ residentId: null, text: '所幸沒有人失業' });
      return;
    }
    default:
      return;
  }
}

function meetingPlace(world: World, a: Resident, b: Resident): { option: Option; label: string } | null {
  const hour = hourOf(world.time);
  const opts = ACTIONS.socialize.options(world, a, hour);
  if (opts.length === 0) return null;
  const pos = (r: Resident) => {
    const loc = r.location;
    return loc.kind === 'street' ? loc : world.buildings[loc.buildingId].entrance;
  };
  const pa = pos(a);
  const pb = pos(b);
  let best = opts[0];
  let bestD = Infinity;
  for (const o of opts) {
    const e = world.buildings[o.buildingId].entrance;
    const d = Math.abs(e.x - pa.x) + Math.abs(e.y - pa.y) + Math.abs(e.x - pb.x) + Math.abs(e.y - pb.y);
    if (d < bestD) {
      best = o;
      bestD = d;
    }
  }
  return { option: { ...best, label: '偶然相遇', duration: 60 }, label: world.buildings[best.buildingId].name };
}


export function formatMinutes(m: number): string {
  const h = Math.floor(m / 60);
  const mm = Math.round(m % 60);
  return h > 0 ? `${h} 小時 ${mm} 分` : `${mm} 分`;
}
