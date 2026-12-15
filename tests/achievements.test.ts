import { describe, expect, it } from 'vitest';
import {
  AchievementTracker, TOUCH_WINDOW, achievementPoints, migrateProfile, newProfile, progressOf, rankOf, achievementsFor,
} from '../src/meta/achievements';
import { generateWorld } from '../src/sim/cityGen';
import { castSpell, grantPower } from '../src/sim/commands';
import { logEvent } from '../src/sim/events';
import { run } from '../src/sim/tick';
import type { World } from '../src/sim/world';

function setup(side: 'god' | 'demon') {
  const world = generateWorld(42, side);
  const tracker = new AchievementTracker(newProfile());
  tracker.begin(world);
  return { world, tracker };
}

const ids = (w: World) => Object.keys(w.residents);

function fakeEvent(w: World, type: string, actors: string[]) {
  logEvent(w, { type, drama: 7, actors, where: null, text: type });
}

describe('achievement data', () => {
  it('has a dozen achievements per side, all reachable ranks', () => {
    for (const side of ['god', 'demon'] as const) {
      const list = achievementsFor(side);
      expect(list.length).toBe(12);
      expect(new Set(list.map((a) => a.id)).size).toBe(12);
      const all = newProfile();
      for (const a of list) all[side].unlocked[a.id] = 1;
      expect(rankOf(side, all[side])).toBe(4);
    }
  });
});

describe('tracking', () => {
  it('counts casts and pays out once', () => {
    const { world, tracker } = setup('god');
    const [a] = ids(world);
    expect(castSpell(world, 'good_dream', [a]).ok).toBe(true);
    const unlocks = tracker.onCast(world, 'good_dream', 1000);
    expect(unlocks.map((u) => u.achievement.id)).toEqual(['first_light']);
    expect(tracker.profile.god.currency).toBe(10);
    expect(tracker.onCast(world, 'good_dream', 1001)).toEqual([]);
    expect(tracker.profile.god.progress.sweet_dreams).toBe(2);
    expect(tracker.profile.god.unlocked.first_light).toBe(1000);
  });

  it('credits only what happens to people the player touched recently', () => {
    const { world, tracker } = setup('god');
    const [a, b, c] = ids(world);
    fakeEvent(world, 'friends', [a, b]);
    tracker.update(world, 0);
    expect(tracker.profile.god.progress.good_company ?? 0).toBe(0);
    world.player.touched[a] = world.time;
    for (let i = 0; i < 3; i++) fakeEvent(world, 'friends', [a, c]);
    const unlocks = tracker.update(world, 0);
    expect(unlocks.map((u) => u.achievement.id)).toContain('good_company');
    // Influence wears off.
    world.player.touched[b] = world.time - TOUCH_WINDOW - 1;
    fakeEvent(world, 'couple', [b, c]);
    tracker.update(world, 0);
    expect(tracker.profile.god.progress.matchmaker ?? 0).toBe(0);
  });

  it('counts different people for distinct goals, across events', () => {
    const { world, tracker } = setup('demon');
    const people = ids(world).slice(0, 10);
    for (const id of people) world.player.touched[id] = world.time;
    for (const id of people.slice(0, 5)) {
      fakeEvent(world, 'theft', [id]);
      fakeEvent(world, 'caught', [id]);
    }
    tracker.update(world, 0);
    expect(tracker.profile.demon.progress.crime_wave).toBe(5);
    for (const id of people.slice(5)) fakeEvent(world, 'theft', [id]);
    const unlocks = tracker.update(world, 0);
    expect(unlocks.map((u) => u.achievement.id)).toContain('crime_wave');
    expect(tracker.profile.demon.distinct.crime_wave).toBeUndefined();
  });

  it('only counts events from after the city was picked up', () => {
    const { world, tracker } = setup('god');
    const [a, b] = ids(world);
    world.player.touched[a] = world.time;
    for (let i = 0; i < 3; i++) fakeEvent(world, 'friends', [a, b]);
    tracker.begin(world);
    tracker.update(world, 0);
    expect(tracker.profile.god.progress.good_company ?? 0).toBe(0);
  });

  it('needs the city mood to hold for the whole stretch', () => {
    const { world, tracker } = setup('god');
    const dawn = achievementsFor('god').find((a) => a.id === 'dawn')!;
    const lift = (v: number) => Object.values(world.residents).forEach((r) => (r.mood.hope = v));
    lift(80);
    tracker.update(world, 0);
    world.time += 120;
    lift(80);
    tracker.update(world, 0);
    expect(progressOf(tracker, world, 'god', dawn)[0]).toBe(2);
    lift(10);
    world.time += 1;
    tracker.update(world, 0);
    expect(progressOf(tracker, world, 'god', dawn)[0]).toBe(0);
    lift(80);
    for (let h = 0; h <= 3; h++) {
      world.time += 60;
      tracker.update(world, 0);
    }
    expect(tracker.profile.god.unlocked.dawn).toBeDefined();
  });

  it('raises the rank as achievements add up, and reports it', () => {
    const { world, tracker } = setup('demon');
    const sp = tracker.profile.demon;
    sp.unlocked.unease = 1;
    sp.unlocked.petty = 1;
    expect(rankOf('demon', sp)).toBe(1);
    world.player.touched[ids(world)[0]] = world.time;
    castSpell(world, 'whisper', [ids(world)[0]]);
    const [u] = tracker.onCast(world, 'whisper', 5);
    expect(u.newRank).toBe(2);
    expect(achievementPoints('demon', sp)).toBe(3);
  });

  it('plays a real stretch of the city and stays sane', () => {
    const { world, tracker } = setup('god');
    world.player.rank = 4;
    for (let d = 0; d < 3; d++) {
      for (const id of ids(world).slice(0, 8)) {
        world.player.power = 100;
        world.player.cooldowns = {};
        if (castSpell(world, 'good_dream', [id]).ok) tracker.onCast(world, 'good_dream', d);
      }
      run(world, 1440);
      tracker.update(world, d);
    }
    expect(tracker.profile.god.unlocked.first_light).toBeDefined();
    expect(tracker.profile.god.unlocked.sweet_dreams).toBeDefined();
    expect(JSON.parse(JSON.stringify(tracker.profile))).toEqual(tracker.profile);
  }, 30_000);
});

describe('rewards', () => {
  it('exchanges into power without going over the cap', () => {
    const w = generateWorld(1, 'god');
    w.player.power = 90;
    expect(grantPower(w, 20)).toBe(10);
    expect(w.player.power).toBe(100);
  });

  it('upgrades stored profiles', () => {
    const p = migrateProfile({ god: { unlocked: { dawn: 1 } } } as never);
    expect(p.god.unlocked.dawn).toBe(1);
    expect(p.god.currency).toBe(0);
    expect(p.demon.progress).toEqual({});
  });
});
