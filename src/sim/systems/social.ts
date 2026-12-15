import { tell } from '../events';
import type { Rng } from '../rng';
import { relocate } from '../homes';
import { type ActionType, type Id, type Moment, type Resident, type Tie, type World, addStat, clamp, isCouple } from '../world';

/**
 * Chance per minute that someone doing this strikes up a conversation with somebody
 * in the same room (split over everyone there, so crowds don't multiply it).
 */
const TALK_RATE: Partial<Record<ActionType, number>> = {
  socialize: 0.12,
  eat: 0.05,
  stroll: 0.03,
  relax: 0.025,
  shop: 0.015,
  work: 0.01,
};

/** Affinity at which acquaintances become friends / enemies, and fall back. */
const FRIEND_AT = 40;
const FRIEND_LOST = 15;
const ENEMY_AT = -40;
const ENEMY_LOST = -15;
/** Both must like each other at least this much before anyone confesses. */
const CRUSH_AT = 62;
/** Partners split up when their affinity sinks below this. */
const BREAKUP_AT = 10;
const ADULT = 18;
const MAX_AGE_GAP = 12;

/** People talk, get closer or fall out: once per game minute, after everyone has acted. */
export function updateSocial(world: World, rng: Rng): void {
  const rooms = new Map<Id, Resident[]>();
  for (const r of Object.values(world.residents)) {
    if (r.moment && r.moment.until <= world.time) r.moment = null;
    const a = r.action;
    if (!a || a.startedAt < 0 || !TALK_RATE[a.type] || r.age < 6) continue;
    if (r.location.kind !== 'building' || r.location.roomId !== a.roomId) continue;
    const list = rooms.get(a.roomId);
    if (list) list.push(r);
    else rooms.set(a.roomId, [r]);
  }
  for (const people of rooms.values()) {
    if (people.length < 2) continue;
    const share = 1 / (people.length - 1);
    for (let i = 0; i < people.length; i++) {
      for (let j = i + 1; j < people.length; j++) {
        const a = people[i];
        const b = people[j];
        let rate = ((TALK_RATE[a.action!.type] ?? 0) + (TALK_RATE[b.action!.type] ?? 0)) / 2;
        // Enemies keep their distance, and a fresh fight needs time to cool off.
        if (a.ties[b.id] === 'enemy') rate *= 0.25;
        if (stillFighting(world, a, b)) continue;
        if (rng.next() < rate * share) interact(world, a, b, rng);
      }
    }
  }
}

function stillFighting(world: World, a: Resident, b: Resident): boolean {
  const m = a.moment;
  return !!m && m.kind === 'fight' && m.withId === b.id && m.until > world.time;
}

/** Two people in the same room talk: usually they get closer, sometimes it goes wrong. */
export function interact(world: World, a: Resident, b: Resident, rng: Rng): void {
  a.relations[b.id] ??= 0;
  b.relations[a.id] ??= 0;
  if (rng.next() < conflictChance(world, a, b)) quarrel(world, a, b, rng);
  else chat(world, a, b, rng);
}

function chat(world: World, a: Resident, b: Resident, rng: Rng): void {
  const fit = compatibility(a, b);
  for (const [x, y] of [[a, b], [b, a]] as const) {
    const delta = 1.8 + fit * 3.5 + x.traits.kindness * 1.5 + (rng.next() * 2 - 1) * 1.5;
    x.relations[y.id] = clampRel(x.relations[y.id] + delta);
    x.needs.social = clamp(x.needs.social + 4);
    addStat(x, 'mood.happiness', a.ties[b.id] ? 1.5 : 0.8);
    setMoment(world, x, 'chat', y.id, 6);
  }
  updateTies(world, a, b, rng);
  maybeConfess(world, a, b, rng);
}

/**
 * A quarrel. Strangers bicker and forget (not recorded); between friends, family,
 * partners or enemies it is remembered, and enemies with some nerve may come to blows.
 * `minDrama` lets a spell make sure it is recorded.
 */
export function quarrel(world: World, a: Resident, b: Resident, rng: Rng, minDrama = 0): void {
  a.relations[b.id] ??= 0;
  b.relations[a.id] ??= 0;
  const tie = a.ties[b.id];
  const before = (a.relations[b.id] + b.relations[a.id]) / 2;
  const nerve = (a.traits.courage + b.traits.courage) / 2;
  const blows = before <= -50 && nerve > 0 && rng.next() < 0.3;

  for (const [x, y] of [[a, b], [b, a]] as const) {
    const hurt = 8 + rng.next() * 8 + (x.traits.kindness < 0 ? 4 : 0);
    x.relations[y.id] = clampRel(x.relations[y.id] - hurt);
    addStat(x, 'mood.stress', blows ? 20 : 8);
    addStat(x, 'mood.anxiety', blows ? 12 : 4);
    addStat(x, 'mood.happiness', blows ? -15 : -6);
    if (blows) x.needs.safety = clamp(x.needs.safety - 30);
    setMoment(world, x, 'fight', y.id, blows ? 240 : 45);
  }

  if (blows) tell(world, rng, 'fight', [a.id, b.id], a.location);
  else if (isCouple(tie) || tie === 'family' || tie === 'friend' || before >= FRIEND_AT) {
    // A squabble between people who love each other is everyday and soon forgotten (3);
    // when things were already strained it is remembered (5).
    const base = before < FRIEND_AT + 10 ? 5 : 3;
    tell(world, rng, 'quarrelClose', [a.id, b.id], a.location, Math.max(base, minDrama) - 5);
  } else {
    // Bickering strangers are forgotten; bickering enemies are not.
    const base = tie === 'enemy' ? 4 : 3;
    tell(world, rng, 'quarrel', [a.id, b.id], a.location, Math.max(base, minDrama) - 3);
  }
  updateTies(world, a, b, rng);
}

/** How alike two people are, −1..1 (most pairs land a little above 0). */
export function compatibility(a: Resident, b: Resident): number {
  const keys = Object.keys(a.traits) as (keyof Resident['traits'])[];
  let diff = 0;
  for (const k of keys) diff += Math.abs(a.traits[k] - b.traits[k]);
  return 1 - diff / keys.length;
}

function conflictChance(world: World, a: Resident, b: Resident): number {
  const stress = (a.mood.stress + b.mood.stress) / 200;
  const avg = (a.relations[b.id] + b.relations[a.id]) / 2;
  const hostility = Math.max(0, -avg) / 100;
  const warmth = Math.max(0, avg) / 100;
  const kindness = (a.traits.kindness + b.traits.kindness) / 2;
  // Affection makes people forgiving; stress and grudges make them snap.
  let p = (0.03 + stress * 0.14) * (1 - warmth * 0.6) + hostility * 0.4 - kindness * 0.03;
  for (const r of [a, b]) {
    for (const m of r.modifiers) if (m.quarrel && m.expiresAt > world.time) p += m.quarrel;
  }
  return Math.max(0.01, Math.min(0.75, p));
}

/** Promote or demote a pair's tie after their affinity changed. */
function updateTies(world: World, a: Resident, b: Resident, rng: Rng): void {
  const tie = a.ties[b.id];
  const avg = (a.relations[b.id] + b.relations[a.id]) / 2;
  if (tie === 'family') return;
  if (isCouple(tie)) {
    if (avg < BREAKUP_AT) {
      setTie(a, b, 'ex');
      delete a.coupledAt;
      delete b.coupledAt;
      for (const x of [a, b]) {
        addStat(x, 'mood.happiness', tie === 'spouse' ? -30 : -20);
        addStat(x, 'mood.stress', 12);
        addStat(x, 'mood.anxiety', 10);
        setMoment(world, x, 'sad', x === a ? b.id : a.id, 40);
      }
      tell(world, rng, tie === 'spouse' ? 'divorce' : 'breakup', [a.id, b.id], a.location);
      // A divorced couple stops sharing a home: one of them finds another place (or leaves town).
      if (tie === 'spouse' && a.homeRoomId === b.homeRoomId) relocate(world, rng, b.traits.courage > a.traits.courage ? b : a, '離婚後搬了出去');
    }
    return;
  }
  if (tie !== 'enemy' && avg <= ENEMY_AT) {
    setTie(a, b, 'enemy');
    tell(world, rng, 'enemies', [a.id, b.id], a.location);
  } else if (tie === 'enemy' && avg > ENEMY_LOST) {
    setTie(a, b, null);
  } else if (tie !== 'friend' && tie !== 'enemy' && avg >= FRIEND_AT) {
    setTie(a, b, 'friend');
    for (const x of [a, b]) {
      addStat(x, 'mood.happiness', 6);
      addStat(x, 'mood.hope', 4);
      setMoment(world, x, 'friend', x === a ? b.id : a.id, 15);
    }
    tell(world, rng, 'friends', [a.id, b.id], a.location);
  } else if (tie === 'friend' && avg < FRIEND_LOST) {
    setTie(a, b, null);
  }
}

/** Close friends who are both free may become a couple; the keener one asks. */
function maybeConfess(world: World, a: Resident, b: Resident, rng: Rng): void {
  if (a.ties[b.id] !== 'friend') return;
  if (a.age < ADULT || b.age < ADULT || Math.abs(a.age - b.age) > MAX_AGE_GAP) return;
  if (partnerOf(a) || partnerOf(b)) return;
  if (Math.max(a.relations[b.id], b.relations[a.id]) < CRUSH_AT) return;
  if (rng.next() > 0.15) return;

  const [asker, asked] = a.relations[b.id] >= b.relations[a.id] ? [a, b] : [b, a];
  const yes = clamp((asked.relations[asker.id] - 35) / 40 + compatibility(a, b) * 0.1, 0, 0.95);
  if (rng.next() < yes) {
    setTie(a, b, 'partner');
    a.coupledAt = b.coupledAt = world.time;
    for (const x of [a, b]) {
      const y = x === a ? b : a;
      x.relations[y.id] = clampRel(x.relations[y.id] + 10);
      addStat(x, 'mood.happiness', 20);
      addStat(x, 'mood.hope', 15);
      addStat(x, 'mood.stress', -10);
      setMoment(world, x, 'love', y.id, 45);
    }
    tell(world, rng, 'couple', [asker.id, asked.id], a.location);
  } else {
    // Back to square one-ish: they stay friends, the asker nurses a bruise.
    asker.relations[asked.id] = Math.min(asker.relations[asked.id], FRIEND_AT + 5);
    addStat(asker, 'mood.happiness', -15);
    addStat(asker, 'mood.stress', 10);
    addStat(asker, 'mood.anxiety', 8);
    setMoment(world, asker, 'sad', asked.id, 40);
    tell(world, rng, 'rejected', [asker.id, asked.id], a.location);
  }
}

/** Midnight: ties that aren't tended fade a little; family and partners hold steadier. */
export function fadeRelations(world: World): void {
  for (const r of Object.values(world.residents)) {
    for (const [id, v] of Object.entries(r.relations)) {
      const tie = r.ties[id];
      if (tie === 'family') continue;
      const step = isCouple(tie) ? 0.5 : 1.5;
      const next = Math.abs(v) <= step ? 0 : v - Math.sign(v) * step;
      r.relations[id] = next;
    }
  }
  // Drop friend/enemy labels that faded past their threshold (silently: nobody notices the day it happens).
  for (const r of Object.values(world.residents)) {
    for (const [id, tie] of Object.entries(r.ties)) {
      const other = world.residents[id];
      if (!other) continue;
      const avg = ((r.relations[id] ?? 0) + (other.relations[r.id] ?? 0)) / 2;
      if ((tie === 'friend' && avg < FRIEND_LOST) || (tie === 'enemy' && avg > ENEMY_LOST)) setTie(r, other, null);
    }
  }
}

export function partnerOf(r: Resident): Id | null {
  for (const [id, tie] of Object.entries(r.ties)) if (isCouple(tie)) return id;
  return null;
}

export function setTie(a: Resident, b: Resident, tie: Tie | null): void {
  if (tie) {
    a.ties[b.id] = tie;
    b.ties[a.id] = tie;
  } else {
    delete a.ties[b.id];
    delete b.ties[a.id];
  }
}

function setMoment(world: World, r: Resident, kind: Moment['kind'], withId: Id | null, minutes: number): void {
  // A chat never hides something bigger that is still showing.
  if (kind === 'chat' && r.moment && r.moment.kind !== 'chat' && r.moment.until > world.time) return;
  r.moment = { kind, withId, until: world.time + minutes };
}

export function clampRel(v: number): number {
  return Math.round(Math.max(-100, Math.min(100, v)) * 10) / 10 || 0; // no -0: it would not survive JSON
}
