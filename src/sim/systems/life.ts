import { tell } from '../events';
import { householdOf, moveHome, removeResident, spaceIn, vacantUnits } from '../homes';
import { JOBS, type Job, jobOf } from '../jobs';
import { MIN_STAFF, createResident, pickWorkplace, uniqueName, weightedPick } from '../population';
import type { Rng } from '../rng';
import { DAYS_PER_YEAR, dayOf, seasonOf } from '../time';
import { type Id, type Resident, type World, addStat, findRoom, isCouple } from '../world';
import { setTie } from './social';

/** The city stops attracting newcomers past this many people. */
export const MAX_POPULATION = 70;
const ADULT_AGE = 22;
const RETIRE_AGE = 65;
const SCHOOL_AGE = 6;

/**
 * Midnight: the slow turns of life. People age at the new year, fall ill, die, marry,
 * have children, find work, give up on the city or arrive in it.
 */
export function dailyLife(world: World, rng: Rng): void {
  if (world.time >= DAYS_PER_YEAR * 1440 && (dayOf(world.time) - 1) % DAYS_PER_YEAR === 0) newYear(world, rng);
  for (const r of Object.values(world.residents)) illness(world, r, rng);
  deaths(world, rng);
  weddings(world, rng);
  births(world, rng);
  hiring(world, rng);
  moveOuts(world, rng);
  moveIns(world, rng);
}

// ---------------------------------------------------------------- years

export function newYear(world: World, rng: Rng): void {
  tell(world, rng, 'newyear', [], null);
  for (const r of Object.values(world.residents)) {
    r.age += 1;
    if (r.jobId === 'child' && r.age >= SCHOOL_AGE) {
      giveJob(world, rng, r, JOBS.student);
      tell(world, rng, 'grownup', [r.id], r.location);
    } else if (r.jobId === 'student' && r.age >= ADULT_AGE) {
      giveJob(world, rng, r, JOBS.unemployed);
      tell(world, rng, 'graduate', [r.id], r.location);
    } else if (r.age >= RETIRE_AGE && jobOf(r.jobId).workplace !== null) {
      giveJob(world, rng, r, JOBS.retired);
      tell(world, rng, 'retire', [r.id], r.location);
    }
  }
}

function giveJob(world: World, rng: Rng, r: Resident, job: Job): void {
  r.jobId = job.id;
  r.workplaceId = pickWorkplace(rng, Object.values(world.buildings), job, r.homeBuildingId);
  r.wageFactor = 1;
}

// ---------------------------------------------------------------- health and death

/** Chance of falling ill today: higher for the old, the young, the stressed, and in winter. */
export function illnessChance(world: World, r: Resident): number {
  const season = seasonOf(world.time);
  return (
    0.008 +
    (r.age >= 60 ? 0.012 : 0) +
    (r.age < 6 ? 0.01 : 0) +
    (season === 'winter' ? 0.02 : season === 'autumn' ? 0.006 : 0) +
    (r.mood.stress > 60 ? 0.01 : 0)
  );
}

function illness(world: World, r: Resident, rng: Rng): void {
  if (r.health < 60 || rng.next() >= illnessChance(world, r)) return;
  r.health = Math.max(5, r.health - rng.int(30, 55));
  addStat(r, 'mood.happiness', -10);
  addStat(r, 'mood.anxiety', 8);
  tell(world, rng, 'sick', [r.id], r.location);
}

/** Chance of dying today: old age, and serious illness (much worse for the elderly). */
export function deathChance(r: Resident): number {
  const age = Math.max(0, r.age - 70) * 0.001;
  const ill = r.health < 30 ? ((30 - r.health) / 30) * (r.age >= 60 ? 0.12 : 0.015) : 0;
  return age + ill;
}

function deaths(world: World, rng: Rng): void {
  for (const r of Object.values(world.residents)) {
    if (rng.next() < deathChance(r)) die(world, rng, r);
  }
}

/** Someone passes away: the city records it, the people close to them grieve. */
export function die(world: World, rng: Rng, r: Resident): void {
  tell(world, rng, 'death', [r.id], r.location, 0, { c: String(r.age) });
  let mourner: Resident | null = null;
  for (const [id, tie] of Object.entries(r.ties)) {
    const o = world.residents[id];
    if (!o) continue;
    const close = isCouple(tie) || tie === 'family';
    addStat(o, 'mood.happiness', close ? -35 : tie === 'friend' ? -12 : 0);
    if (close) {
      addStat(o, 'mood.stress', 20);
      addStat(o, 'mood.anxiety', 12);
      o.moment = { kind: 'sad', withId: null, until: world.time + 120 };
      if (!mourner || isCouple(tie)) mourner = o;
    }
  }
  if (mourner) tell(world, rng, 'grief', [mourner.id, r.id], mourner.location);
  removeResident(world, r.id);
}

// ---------------------------------------------------------------- love and family

function couples(world: World, tie: 'partner' | 'spouse'): [Resident, Resident][] {
  const out: [Resident, Resident][] = [];
  for (const a of Object.values(world.residents)) {
    for (const [id, t] of Object.entries(a.ties)) {
      const b = world.residents[id];
      if (t === tie && b && a.id < b.id) out.push([a, b]);
    }
  }
  return out;
}

/** Couples who have been together a while and are still very close may marry and move in together. */
export function weddings(world: World, rng: Rng): void {
  for (const [a, b] of couples(world, 'partner')) {
    if (a.age < ADULT_AGE || b.age < ADULT_AGE) continue;
    if (Math.min(a.relations[b.id] ?? 0, b.relations[a.id] ?? 0) < 75) continue;
    if (world.time - Math.max(a.coupledAt ?? 0, b.coupledAt ?? 0) < 3 * 1440) continue;
    if (rng.next() >= 0.2) continue;
    setTie(a, b, 'spouse');
    for (const x of [a, b]) {
      addStat(x, 'mood.happiness', 25);
      addStat(x, 'mood.hope', 20);
      x.moment = { kind: 'love', withId: x === a ? b.id : a.id, until: world.time + 600 };
    }
    tell(world, rng, 'wedding', [a.id, b.id], a.location);
    moveInTogether(world, a, b);
  }
}

function moveInTogether(world: World, a: Resident, b: Resident): void {
  if (a.homeRoomId === b.homeRoomId) return;
  if (spaceIn(world, a.homeRoomId) > 0) return moveHome(world, b, a.homeRoomId);
  if (spaceIn(world, b.homeRoomId) > 0) return moveHome(world, a, b.homeRoomId);
  const free = vacantUnits(world)[0];
  if (free) {
    moveHome(world, a, free.room.id);
    moveHome(world, b, free.room.id);
  }
}

/** Married couples with room at home sometimes have a baby. */
export function births(world: World, rng: Rng): void {
  for (const [a, b] of couples(world, 'spouse')) {
    if (a.homeRoomId !== b.homeRoomId) continue;
    if (a.age < ADULT_AGE || b.age < ADULT_AGE || a.age > 42 || b.age > 42) continue;
    const home = householdOf(world, a.homeRoomId);
    if (home.length >= findRoom(world, a.homeRoomId).room.capacity || home.some((r) => r.age < 1)) continue;
    if (rng.next() >= 0.03) continue;
    const baby = bornTo(world, rng, a, b);
    for (const p of [a, b]) {
      addStat(p, 'mood.happiness', 20);
      addStat(p, 'mood.hope', 20);
    }
    tell(world, rng, 'birth', [a.id, b.id, baby.id], a.location, 0, { c: baby.name });
  }
}

function bornTo(world: World, rng: Rng, a: Resident, b: Resident): Resident {
  const used = new Set(Object.values(world.residents).map((r) => r.name));
  const ref = findRoom(world, a.homeRoomId);
  const baby = createResident(rng, {
    id: `r${world.nextId++}`,
    name: uniqueName(rng, used, a.name[0]),
    age: 0,
    jobId: JOBS.child.id,
    workplaceId: null,
    homeBuildingId: a.homeBuildingId,
    homeRoomId: a.homeRoomId,
    homeFloor: ref.floor.level,
    money: 0,
    time: world.time,
  });
  baby.mood.stress = 0;
  world.residents[baby.id] = baby;
  for (const m of householdOf(world, a.homeRoomId)) {
    if (m.id === baby.id) continue;
    const parent = m === a || m === b;
    setTie(m, baby, 'family');
    m.relations[baby.id] = parent ? 90 : 60;
    baby.relations[m.id] = parent ? 90 : 60;
  }
  return baby;
}

// ---------------------------------------------------------------- work

/** People without work look for it; a new job is a lift (hope for gods). */
export function hiring(world: World, rng: Rng): void {
  for (const r of Object.values(world.residents)) {
    if (r.jobId !== 'unemployed' || r.age < ADULT_AGE || r.age >= RETIRE_AGE) continue;
    if (rng.next() >= 0.12) continue;
    giveJob(world, rng, r, openJob(world, rng));
    addStat(r, 'mood.hope', 20);
    addStat(r, 'mood.anxiety', -15);
    tell(world, rng, 'hired', [r.id], r.location, 0, { c: jobOf(r.jobId).name });
  }
}

/** A job where the city is short-handed, or else a common one. */
function openJob(world: World, rng: Rng): Job {
  const staff = new Map<Id, number>();
  for (const r of Object.values(world.residents)) if (r.workplaceId) staff.set(r.workplaceId, (staff.get(r.workplaceId) ?? 0) + 1);
  const adult = Object.values(JOBS).filter(
    (j) => j.weight > 0 && j.workplace !== null && (j.workplace === 'home' || Object.values(world.buildings).some((b) => b.type === j.workplace)),
  );
  for (const b of Object.values(world.buildings)) {
    const need = MIN_STAFF[b.type];
    if (need && (staff.get(b.id) ?? 0) < need) {
      const job = adult.find((j) => j.workplace === b.type);
      if (job) return job;
    }
  }
  return weightedPick(rng, adult);
}

// ---------------------------------------------------------------- moving

/** Unhappy, worried people with nothing holding them here eventually leave. */
export function moveOuts(world: World, rng: Rng): void {
  for (const r of Object.values(world.residents)) {
    const miserable = r.mood.happiness < 32 && (r.mood.anxiety > 55 || r.money < 0);
    r.misery = miserable ? r.misery + 1 : Math.max(0, r.misery - 1);
    const rooted = Object.entries(r.ties).some(([id, t]) => (isCouple(t) || t === 'family') && world.residents[id]);
    if (r.age < ADULT_AGE || rooted) continue;
    if ((r.misery >= 3 && rng.next() < 0.4) || r.money < -1500) {
      tell(world, rng, 'moveout', [r.id], r.location);
      removeResident(world, r.id);
    }
  }
}

/** A city with homes to spare and happy people draws newcomers; an empty one draws them faster. */
export function moveInChance(world: World): number {
  const people = Object.values(world.residents);
  if (people.length >= MAX_POPULATION) return 0;
  const happy = people.reduce((s, r) => s + r.mood.happiness, 0) / Math.max(1, people.length);
  return Math.max(0.05, Math.min(0.7, 0.15 + (happy - 50) / 80 + (people.length < 45 ? 0.3 : 0)));
}

export function moveIns(world: World, rng: Rng): void {
  if (rng.next() >= moveInChance(world)) return;
  const unit = rng.pick(vacantUnits(world).length > 0 ? vacantUnits(world) : [null]);
  if (!unit) return;
  const used = new Set(Object.values(world.residents).map((r) => r.name));
  const couple = rng.next() < 0.3;
  const edge = arrivalPoint(world, rng);
  const arrivals: Resident[] = [];
  for (let i = 0; i < (couple ? 2 : 1); i++) {
    const job = openJob(world, rng);
    const r = createResident(rng, {
      id: `r${world.nextId++}`,
      name: uniqueName(rng, used),
      age: rng.int(ADULT_AGE, 50),
      jobId: job.id,
      workplaceId: pickWorkplace(rng, Object.values(world.buildings), job, unit.building.id),
      homeBuildingId: unit.building.id,
      homeRoomId: unit.room.id,
      homeFloor: unit.floor.level,
      money: rng.int(1200, 4000),
      time: world.time,
      arriving: edge,
    });
    world.residents[r.id] = r;
    unit.room.ownerId ??= r.id;
    arrivals.push(r);
  }
  if (arrivals.length === 2) {
    setTie(arrivals[0], arrivals[1], 'spouse');
    arrivals[0].relations[arrivals[1].id] = rng.int(60, 85);
    arrivals[1].relations[arrivals[0].id] = rng.int(60, 85);
  }
  const where = { kind: 'building' as const, buildingId: unit.building.id, floor: unit.floor.level, roomId: unit.room.id };
  tell(world, rng, 'movein', arrivals.map((r) => r.id), where);
}

/** A road tile on the edge of the map: where newcomers walk in from. */
function arrivalPoint(world: World, rng: Rng): { x: number; y: number } {
  const n = world.map.width;
  const along = rng.int(2, n - 3);
  return rng.pick([
    { x: 0, y: along },
    { x: n - 1, y: along },
    { x: along, y: 0 },
    { x: along, y: n - 1 },
  ]);
}
