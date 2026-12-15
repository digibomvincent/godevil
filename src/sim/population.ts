import names from '../data/names.json';
import { JOBS, type Job } from './jobs';
import type { Rng } from './rng';
import type { Building, Id, Resident, Room } from './world';

/** Create the starting residents: everyone at home, asleep, at the given time. */
export function generateResidents(
  buildings: Record<Id, Building>,
  rng: Rng,
  time: number,
  count: number,
): Record<Id, Resident> {
  const all = Object.values(buildings);
  const units: { building: Building; floor: number; room: Room }[] = [];
  for (const b of all) {
    if (b.type !== 'apartment') continue;
    for (const f of b.floors) for (const room of f.rooms) {
      if (room.purpose === 'unit') units.push({ building: b, floor: f.level, room });
    }
  }
  if (units.length === 0) throw new Error('City has no homes');
  const homes = rng.shuffle(units);

  const adultJobs = Object.values(JOBS).filter(
    (j) => j.weight > 0 && (j.workplace === null || j.workplace === 'home' || all.some((b) => b.type === j.workplace)),
  );
  const usedNames = new Set<string>();
  const residents: Record<Id, Resident> = {};

  // Staff every workplace first (e.g. a hospital always has doctors), then fill the rest by weight.
  const staffing: { job: Job; buildingId: Id }[] = [];
  for (const b of all) {
    for (const j of adultJobs) {
      if (j.workplace !== b.type) continue;
      for (let k = 0; k < (MIN_STAFF[b.type] ?? 1); k++) staffing.push({ job: j, buildingId: b.id });
    }
  }
  let nextStaff = 0;

  let homeIndex = 0;
  let leftInHome = 0;
  for (let i = 0; i < count; i++) {
    if (leftInHome === 0) {
      homeIndex = (homeIndex + (i === 0 ? 0 : 1)) % homes.length;
      leftInHome = rng.int(1, 3);
    }
    leftInHome--;
    const home = homes[homeIndex];
    home.room.ownerId ??= `r${i}`;

    const roll = rng.next();
    const age = roll < 0.15 ? rng.int(16, 21) : roll < 0.9 ? rng.int(22, 64) : rng.int(65, 82);
    let job: Job;
    let workplaceId: Id | null;
    if (age < 22) job = JOBS.student;
    else if (age >= 65) job = JOBS.retired;
    else if (nextStaff < staffing.length) job = staffing[nextStaff].job;
    else job = weightedPick(rng, adultJobs);
    if (age >= 22 && age < 65 && nextStaff < staffing.length) {
      workplaceId = staffing[nextStaff++].buildingId;
    } else {
      workplaceId = pickWorkplace(rng, all, job, home.building.id);
    }

    const id = `r${i}`;
    residents[id] = createResident(rng, {
      id,
      name: uniqueName(rng, usedNames),
      age,
      jobId: job.id,
      workplaceId,
      homeBuildingId: home.building.id,
      homeRoomId: home.room.id,
      homeFloor: home.floor,
      money: job.id === 'student' ? rng.int(300, 900) : rng.int(1500, 6000),
      time,
    });
  }
  bondHouseholds(residents, rng);
  return residents;
}

/** People sharing a home start out close: two adults of a similar age are a couple, the rest family. */
function bondHouseholds(residents: Record<Id, Resident>, rng: Rng): void {
  const homes = new Map<Id, Resident[]>();
  for (const r of Object.values(residents)) {
    const list = homes.get(r.homeRoomId);
    if (list) list.push(r);
    else homes.set(r.homeRoomId, [r]);
  }
  for (const people of homes.values()) {
    for (let i = 0; i < people.length; i++) {
      for (let j = i + 1; j < people.length; j++) {
        const a = people[i];
        const b = people[j];
        const couple =
          a.age >= 22 && b.age >= 22 && Math.abs(a.age - b.age) <= 12 &&
          !Object.values(a.ties).includes('spouse') && !Object.values(b.ties).includes('spouse');
        const tie = couple ? 'spouse' : 'family';
        a.ties[b.id] = b.ties[a.id] = tie;
        a.relations[b.id] = rng.int(couple ? 55 : 50, couple ? 85 : 75);
        b.relations[a.id] = rng.int(couple ? 55 : 50, couple ? 85 : 75);
      }
    }
  }
}

export interface NewResident {
  id: Id;
  name: string;
  age: number;
  jobId: string;
  workplaceId: Id | null;
  homeBuildingId: Id;
  homeRoomId: Id;
  homeFloor: number;
  money: number;
  time: number;
  /** Start somewhere other than asleep at home (e.g. arriving on a street corner). */
  arriving?: { x: number; y: number };
}

/** A fresh resident with random personality and moods. */
export function createResident(rng: Rng, o: NewResident): Resident {
  // `|| 0` turns -0 into 0 so the world survives a JSON round trip unchanged.
  const trait = () => Math.round((rng.next() * 2 - 1) * 100) / 100 || 0;
  const need = (min: number, max: number) => rng.int(min, max);
  const atHome = { kind: 'building' as const, buildingId: o.homeBuildingId, floor: o.homeFloor, roomId: o.homeRoomId };
  return {
    id: o.id,
    name: o.name,
    age: o.age,
    jobId: o.jobId,
    workplaceId: o.workplaceId,
    homeBuildingId: o.homeBuildingId,
    homeRoomId: o.homeRoomId,
    health: need(80, 100),
    needs: { hunger: need(45, 70), energy: need(55, 80), social: need(50, 90), safety: 100, fun: need(50, 90) },
    traits: { diligence: trait(), kindness: trait(), courage: trait(), faith: trait(), desire: trait() },
    mood: { happiness: need(50, 75), stress: need(15, 40), hope: need(25, 55), anxiety: need(15, 40), desire: need(20, 50) },
    money: o.money,
    wageFactor: 1,
    relations: {},
    ties: {},
    moment: null,
    misery: 0,
    location: o.arriving ? { kind: 'street', x: o.arriving.x, y: o.arriving.y } : atHome,
    action: o.arriving
      ? null
      : {
          type: 'sleep',
          label: '睡覺',
          buildingId: o.homeBuildingId,
          floor: o.homeFloor,
          roomId: o.homeRoomId,
          cost: 0,
          duration: null,
          steps: [{ kind: 'do' }],
          startedAt: o.time,
        },
    lastDecision: o.time,
    modifiers: [],
    history: [],
  };
}

/** Minimum staff per workplace building type. */
export const MIN_STAFF: Partial<Record<string, number>> = { office: 2, hospital: 2, police: 2, shop: 1, restaurant: 1, school: 2, gym: 1, bar: 1 };

export function weightedPick(rng: Rng, jobs: Job[]): Job {
  const total = jobs.reduce((s, j) => s + j.weight, 0);
  let r = rng.next() * total;
  for (const j of jobs) {
    r -= j.weight;
    if (r < 0) return j;
  }
  return jobs[jobs.length - 1];
}

export function pickWorkplace(rng: Rng, all: Building[], job: Job, homeId: Id): Id | null {
  if (job.workplace === null) return null;
  if (job.workplace === 'home') return homeId;
  return rng.pick(all.filter((b) => b.type === job.workplace)).id;
}

export function uniqueName(rng: Rng, used: Set<string>, surname?: string): string {
  for (let tries = 0; tries < 100; tries++) {
    const name = (surname ?? rng.pick(names.surnames)) + rng.pick(names.given);
    if (!used.has(name)) {
      used.add(name);
      return name;
    }
  }
  throw new Error('Ran out of names');
}
