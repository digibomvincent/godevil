import { describe, expect, it } from 'vitest';
import { generateWorld } from '../src/sim/cityGen';
import { Rng } from '../src/sim/rng';
import { activeIncidents, incidentAt, startIncident, typhoonNow } from '../src/sim/systems/incidents';
import { run } from '../src/sim/tick';
import { DAYS_PER_SEASON, DAYS_PER_YEAR } from '../src/sim/time';
import { type Building, type World, isClosed } from '../src/sim/world';

function ofType(world: World, type: string): Building {
  return Object.values(world.buildings).find((b) => b.type === type)!;
}

function count(world: World, type: string): number {
  return world.events.filter((e) => e.type === type).length;
}

describe('fire', () => {
  it('empties and shuts the building, hurts some, and reopens later', () => {
    const w = generateWorld(42);
    run(w, 11 * 60); // late morning: the office is busy
    const office = ofType(w, 'office');
    const inside = Object.values(w.residents).filter((r) => r.location.kind === 'building' && r.location.buildingId === office.id);
    expect(inside.length).toBeGreaterThan(0);
    const inc = startIncident(w, new Rng(1), 'fire', office.id)!;
    expect(isClosed(w, office)).toBe(true);
    for (const r of inside) {
      expect(r.location.kind).toBe('street');
      expect(r.mood.anxiety).toBeGreaterThan(20);
    }
    expect(count(w, 'fire')).toBe(1);
    expect(w.events.find((e) => e.type === 'fire')!.drama).toBeGreaterThanOrEqual(7);
    run(w, 120);
    for (const r of Object.values(w.residents)) {
      if (r.location.kind === 'building') expect(r.location.buildingId).not.toBe(office.id);
    }
    run(w, inc.until - w.time + 60);
    expect(w.incidents).not.toContain(inc);
    expect(activeIncidents(w).some((i) => i.buildingIds.includes(office.id))).toBe(false);
    expect(isClosed(w, office)).toBe(false);
    expect(count(w, 'fireOut')).toBeGreaterThanOrEqual(1);
  });

  it('moves families out of a burned apartment block', () => {
    const w = generateWorld(7);
    const flats = ofType(w, 'apartment');
    const tenants = Object.values(w.residents).filter((r) => r.homeBuildingId === flats.id);
    expect(tenants.length).toBeGreaterThan(0);
    startIncident(w, new Rng(2), 'fire', flats.id);
    const moved = tenants.filter((r) => r.homeBuildingId !== flats.id);
    expect(moved.length).toBeGreaterThan(0);
    // Families stay together.
    for (const r of moved) {
      for (const [id, tie] of Object.entries(r.ties)) {
        if (tie === 'spouse' && w.residents[id].homeBuildingId !== flats.id) expect(w.residents[id].homeRoomId).toBe(r.homeRoomId);
      }
    }
    expect(JSON.parse(JSON.stringify(w))).toEqual(w);
  });
});

describe('blackout', () => {
  it('darkens a neighbourhood for a few hours: shops shut, homes and the hospital keep going', () => {
    const w = generateWorld(1);
    run(w, 10 * 60);
    const inc = startIncident(w, new Rng(3), 'blackout', ofType(w, 'shop').id)!;
    expect(inc.buildingIds.length).toBeGreaterThan(1);
    expect(inc.until - inc.start).toBeLessThanOrEqual(6 * 60);
    expect(isClosed(w, ofType(w, 'shop'))).toBe(true);
    for (const id of inc.buildingIds) {
      const b = w.buildings[id];
      expect(isClosed(w, b)).toBe(b.type !== 'apartment' && b.type !== 'hospital');
      expect(incidentAt(w, id, 'blackout')).toBe(inc);
    }
    run(w, inc.until - w.time + 60);
    expect(isClosed(w, ofType(w, 'shop'))).toBe(false);
  });
});

describe('typhoon', () => {
  it('shuts the city except homes, hospital and police, and only comes in summer', () => {
    const w = generateWorld(1);
    w.time = DAYS_PER_SEASON * 1440 + 11 * 60; // summer
    const before = Object.values(w.residents).reduce((s, r) => s + r.mood.anxiety, 0);
    startIncident(w, new Rng(4), 'typhoon');
    expect(typhoonNow(w)).toBe(true);
    const after = Object.values(w.residents).reduce((s, r) => s + r.mood.anxiety, 0);
    expect(after).toBeGreaterThan(before);
    for (const b of Object.values(w.buildings)) {
      expect(isClosed(w, b)).toBe(!['apartment', 'hospital', 'police'].includes(b.type));
    }
    run(w, 90);
    const out = Object.values(w.residents).filter(
      (r) => r.action && r.action.startedAt >= 0 && ['work', 'shop', 'stroll', 'socialize', 'exercise'].includes(r.action.type),
    );
    for (const r of out) expect(['hospital', 'police', 'apartment']).toContain(w.buildings[r.action!.buildingId].type);
  });

  it('happens about once a summer and never in other seasons', () => {
    const w = generateWorld(7);
    run(w, DAYS_PER_YEAR * 1440);
    const typhoons = w.events.filter((e) => e.type === 'typhoon');
    expect(typhoons.length).toBeLessThanOrEqual(1);
    for (const e of typhoons) expect(Math.floor(e.time / 1440 / DAYS_PER_SEASON)).toBe(1);
    expect(JSON.parse(JSON.stringify(w))).toEqual(w);
  }, 30_000);
});

describe('market', () => {
  it('moves savings up or down and makes the news', () => {
    const w = generateWorld(42);
    const rich = Object.values(w.residents).filter((r) => r.money >= 300);
    const money = rich.map((r) => r.money);
    startIncident(w, new Rng(5), 'market');
    const ev = w.events.find((e) => e.type === 'marketUp' || e.type === 'marketDown')!;
    expect(ev.drama).toBeGreaterThanOrEqual(7);
    const up = ev.type === 'marketUp';
    rich.forEach((r, i) => (up ? expect(r.money).toBeGreaterThan(money[i]) : expect(r.money).toBeLessThan(money[i])));
  });
});
