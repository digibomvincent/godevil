import { describe, expect, it } from 'vitest';
import { generateWorld } from '../src/sim/cityGen';
import { spaceIn, vacantUnits } from '../src/sim/homes';
import { Rng } from '../src/sim/rng';
import {
  MAX_POPULATION,
  births,
  deathChance,
  die,
  hiring,
  illnessChance,
  moveInChance,
  moveIns,
  moveOuts,
  newYear,
  weddings,
} from '../src/sim/systems/life';
import { setTie } from '../src/sim/systems/social';
import { run } from '../src/sim/tick';
import { DAYS_PER_SEASON, DAYS_PER_YEAR, isWeekend, seasonOf, solarHour, weekdayOf, yearOf } from '../src/sim/time';
import { type Resident, type World, findRoom } from '../src/sim/world';

/** An Rng that always rolls the same number: 0 makes every chance succeed. */
class FixedRng extends Rng {
  constructor(private readonly v: number) {
    super(1);
  }
  override next(): number {
    return this.v;
  }
}
const always = new FixedRng(0);

/** Passes the first roll, then behaves like a normal Rng (so names etc. vary). */
class LuckyFirstRng extends Rng {
  private first = true;
  override next(): number {
    if (this.first) {
      this.first = false;
      return 0;
    }
    return super.next();
  }
}

function adults(world: World): Resident[] {
  return Object.values(world.residents).filter((r) => r.age >= 22 && r.age < 42 && Object.keys(r.ties).length === 0);
}

function count(world: World, type: string): number {
  return world.events.filter((e) => e.type === type).length;
}

describe('calendar', () => {
  it('runs 7-day weeks and seasons in a 28-day year', () => {
    expect(weekdayOf(0)).toBe(0);
    expect(isWeekend(5 * 1440)).toBe(true);
    expect(isWeekend(7 * 1440)).toBe(false);
    expect(seasonOf(0)).toBe('spring');
    expect(seasonOf(DAYS_PER_SEASON * 1440)).toBe('summer');
    expect(seasonOf(3 * DAYS_PER_SEASON * 1440)).toBe('winter');
    expect(yearOf(DAYS_PER_YEAR * 1440)).toBe(2);
  });

  it('maps sunrise and sunset to 6:00 and 18:00 whatever the season', () => {
    const winter = 3 * DAYS_PER_SEASON * 1440;
    expect(solarHour(winter + 6.9 * 60)).toBeCloseTo(6, 1);
    expect(solarHour(winter + 16.9 * 60)).toBeCloseTo(18, 1);
    expect(solarHour(winter + 12 * 60)).toBeGreaterThan(11);
  });

  it('keeps offices and the school empty at the weekend', () => {
    const w = generateWorld(7);
    run(w, 5 * 1440 + 11 * 60); // Saturday 11:00
    expect(isWeekend(w.time)).toBe(true);
    const working = Object.values(w.residents).filter(
      (r) => r.action?.type === 'work' && ['office_worker', 'teacher', 'student'].includes(r.jobId),
    );
    expect(working).toHaveLength(0);
  });
});

describe('years', () => {
  it('ages everyone and moves them along: school, work, retirement', () => {
    const w = generateWorld(42);
    const [kid, student, worker] = adults(w);
    kid.age = 5;
    kid.jobId = 'child';
    kid.workplaceId = null;
    student.age = 21;
    student.jobId = 'student';
    worker.age = 64;
    worker.jobId = 'office_worker';
    const before = Object.fromEntries(Object.values(w.residents).map((r) => [r.id, r.age]));
    newYear(w, new Rng(1));
    for (const r of Object.values(w.residents)) expect(r.age).toBe(before[r.id] + 1);
    expect(kid.jobId).toBe('student');
    expect(student.jobId).toBe('unemployed');
    expect(worker.jobId).toBe('retired');
    expect(count(w, 'newyear')).toBe(1);
  });
});

describe('health', () => {
  it('makes the old, the very young and winter riskier', () => {
    const w = generateWorld(1);
    const r = adults(w)[0];
    const base = illnessChance(w, r);
    r.age = 80;
    expect(illnessChance(w, r)).toBeGreaterThan(base);
    w.time = 3 * DAYS_PER_SEASON * 1440;
    expect(illnessChance(w, r)).toBeGreaterThan(base + 0.02);
    r.health = 90;
    const healthyOld = deathChance(r);
    r.health = 10;
    expect(deathChance(r)).toBeGreaterThan(healthyOld + 0.05);
    r.age = 30;
    r.health = 100;
    expect(deathChance(r)).toBe(0);
  });

  it('sends the sick to rest or to the doctor until they recover', () => {
    const w = generateWorld(42);
    const r = adults(w)[0];
    w.time += 8 * 60;
    r.health = 25;
    let healing = false;
    for (let i = 0; i < 48 * 60 && r.health < 90; i++) {
      run(w, 1);
      if (r.action?.type === 'heal') healing = true;
    }
    expect(healing).toBe(true);
    expect(r.health).toBeGreaterThanOrEqual(85);
  });

  it('removes the dead cleanly and leaves the family grieving', () => {
    const w = generateWorld(42);
    const r = Object.values(w.residents).find((x) => Object.values(x.ties).includes('spouse'))!;
    const spouseId = Object.entries(r.ties).find(([, t]) => t === 'spouse')![0];
    const spouse = w.residents[spouseId];
    const mood = spouse.mood.happiness;
    die(w, new Rng(3), r);
    expect(w.residents[r.id]).toBeUndefined();
    for (const o of Object.values(w.residents)) {
      expect(o.ties[r.id]).toBeUndefined();
      expect(o.relations[r.id]).toBeUndefined();
      expect(o.moment?.withId).not.toBe(r.id);
    }
    for (const b of Object.values(w.buildings)) for (const f of b.floors) for (const room of f.rooms) expect(room.ownerId).not.toBe(r.id);
    expect(spouse.mood.happiness).toBeLessThan(mood);
    expect(count(w, 'death')).toBe(1);
    expect(count(w, 'grief')).toBe(1);
    run(w, 60); // the city carries on without them
    expect(JSON.parse(JSON.stringify(w))).toEqual(w);
  });
});

describe('love and family', () => {
  it('marries close couples, who then share a home', () => {
    const w = generateWorld(42);
    const [a, b] = adults(w).filter((r, _, all) => r.homeRoomId !== all[0].homeRoomId || r === all[0]);
    setTie(a, b, 'partner');
    a.relations[b.id] = 90;
    b.relations[a.id] = 90;
    a.coupledAt = b.coupledAt = w.time;
    weddings(w, always);
    expect(a.ties[b.id]).toBe('partner'); // too soon
    w.time += 4 * 1440;
    weddings(w, always);
    expect(a.ties[b.id]).toBe('spouse');
    expect(b.ties[a.id]).toBe('spouse');
    expect(a.homeRoomId).toBe(b.homeRoomId);
    expect(count(w, 'wedding')).toBe(1);
  });

  it('gives married couples a baby who stays home and belongs to the family', () => {
    const w = generateWorld(7);
    const [a, b] = Object.values(w.residents)
      .filter((r) => Object.values(r.ties).includes('spouse'))
      .map((r) => [r, w.residents[Object.entries(r.ties).find(([, t]) => t === 'spouse')![0]]] as const)
      .find(([x, y]) => x.homeRoomId === y.homeRoomId && spaceIn(w, x.homeRoomId) > 0)!;
    for (const p of [a, b]) p.age = 30;
    for (const r of Object.values(w.residents)) if (r.homeRoomId === a.homeRoomId) r.age = Math.max(r.age, 1);
    const before = Object.keys(w.residents).length;
    births(w, always);
    const baby = Object.values(w.residents).find((r) => r.age === 0 && r.ties[a.id])!;
    expect(baby).toBeDefined();
    expect(Object.keys(w.residents).length).toBeGreaterThanOrEqual(before + 1);
    expect(baby.jobId).toBe('child');
    expect(baby.homeRoomId).toBe(a.homeRoomId);
    expect(baby.ties[a.id]).toBe('family');
    expect(b.ties[baby.id]).toBe('family');
    expect(count(w, 'birth')).toBeGreaterThanOrEqual(1);
    // A second baby has to wait.
    const n = Object.keys(w.residents).length;
    births(w, always);
    expect(Object.values(w.residents).filter((r) => r.age === 0 && r.homeRoomId === a.homeRoomId)).toHaveLength(1);
    expect(Object.keys(w.residents).length).toBeGreaterThanOrEqual(n);
  });

  it('keeps small children inside their home building', () => {
    const w = generateWorld(7);
    const kid = adults(w)[0];
    kid.age = 3;
    kid.jobId = 'child';
    kid.workplaceId = null;
    for (let i = 0; i < 2 * 1440; i++) {
      run(w, 1);
      if (kid.location.kind === 'building') expect(kid.location.buildingId).toBe(kid.homeBuildingId);
    }
  });
});

describe('work and moving', () => {
  it('finds jobs for the unemployed', () => {
    const w = generateWorld(1);
    const r = adults(w)[0];
    r.jobId = 'unemployed';
    r.workplaceId = null;
    hiring(w, always);
    expect(r.jobId).not.toBe('unemployed');
    expect(count(w, 'hired')).toBeGreaterThanOrEqual(1);
  });

  it('lets the miserable leave, unless family holds them', () => {
    const w = generateWorld(1);
    const loner = adults(w)[0];
    const married = Object.values(w.residents).find((r) => r.age >= 22 && Object.values(r.ties).includes('spouse'))!;
    for (const r of [loner, married]) {
      r.misery = 5;
      r.mood.happiness = 10;
      r.mood.anxiety = 90;
    }
    moveOuts(w, always);
    expect(w.residents[loner.id]).toBeUndefined();
    expect(w.residents[married.id]).toBeDefined();
    expect(count(w, 'moveout')).toBeGreaterThanOrEqual(1);
  });

  it('brings newcomers in from the edge of town into an empty flat, up to a cap', () => {
    const w = generateWorld(42);
    const free = vacantUnits(w).length;
    expect(free).toBeGreaterThan(0);
    const before = Object.keys(w.residents).length;
    moveIns(w, new LuckyFirstRng(5));
    const arrivals = Object.values(w.residents).slice(before);
    expect(arrivals.length).toBeGreaterThanOrEqual(1);
    for (const r of arrivals) {
      expect(r.location.kind).toBe('street');
      expect(findRoom(w, r.homeRoomId).room.purpose).toBe('unit');
    }
    expect(vacantUnits(w).length).toBe(free - 1);
    run(w, 3 * 60);
    expect(JSON.parse(JSON.stringify(w))).toEqual(w);

    while (Object.keys(w.residents).length < MAX_POPULATION) {
      const extra = Object.values(w.residents)[0];
      w.residents[`x${Object.keys(w.residents).length}`] = { ...extra, id: `x${Object.keys(w.residents).length}` };
    }
    expect(moveInChance(w)).toBe(0);
  });

  it('keeps a month of city life consistent and serialisable', () => {
    const w = generateWorld(1);
    run(w, DAYS_PER_YEAR * 1440 + 60);
    const people = Object.values(w.residents);
    expect(people.length).toBeGreaterThan(35);
    expect(people.length).toBeLessThanOrEqual(MAX_POPULATION + 2);
    for (const r of people) {
      for (const id of [...Object.keys(r.ties), ...Object.keys(r.relations)]) expect(w.residents[id]).toBeDefined();
      for (const [id, tie] of Object.entries(r.ties)) expect(w.residents[id].ties[r.id]).toBe(tie);
      expect(findRoom(w, r.homeRoomId).room.purpose).toBe('unit');
    }
    expect(count(w, 'newyear')).toBe(1);
    expect(JSON.parse(JSON.stringify(w))).toEqual(w);
  }, 30_000);
});
