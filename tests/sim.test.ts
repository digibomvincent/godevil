import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RESIDENT_COUNT, generateWorld } from '../src/sim/cityGen';
import { JOBS } from '../src/sim/jobs';
import { findPath } from '../src/sim/path';
import { run, step } from '../src/sim/tick';
import { hourOf } from '../src/sim/time';
import { type ActionType, type World, findRoom, isWalkable, tileAt } from '../src/sim/world';

describe('findPath', () => {
  it('connects every pair of entrances through walkable tiles', () => {
    const { map, buildings } = generateWorld(3);
    const list = Object.values(buildings);
    for (const a of list) {
      for (const b of list) {
        const path = findPath(map, a.entrance, b.entrance);
        expect(path).not.toBeNull();
        expect(path![0]).toEqual(a.entrance);
        expect(path![path!.length - 1]).toEqual(b.entrance);
        for (let i = 0; i < path!.length; i++) {
          expect(isWalkable(tileAt(map, path![i].x, path![i].y))).toBe(true);
          if (i > 0) {
            const d = Math.abs(path![i].x - path![i - 1].x) + Math.abs(path![i].y - path![i - 1].y);
            expect(d).toBe(1);
          }
        }
      }
    }
  });
});

describe('residents', () => {
  it.each([1, 42, 777])('seed %i: 50 residents with homes and valid workplaces', (seed) => {
    const world = generateWorld(seed);
    const rs = Object.values(world.residents);
    expect(rs).toHaveLength(RESIDENT_COUNT);
    expect(new Set(rs.map((r) => r.name)).size).toBe(RESIDENT_COUNT);
    for (const r of rs) {
      const home = findRoom(world, r.homeRoomId);
      expect(home.room.purpose).toBe('unit');
      expect(home.building.id).toBe(r.homeBuildingId);
      const job = JOBS[r.jobId];
      if (job.workplace === null) expect(r.workplaceId).toBeNull();
      else if (job.workplace === 'home') expect(r.workplaceId).toBe(r.homeBuildingId);
      else expect(world.buildings[r.workplaceId!].type).toBe(job.workplace);
    }
  });
});

describe('staffing', () => {
  it.each([1, 42, 777, 31337])('seed %i: every workplace has staff', (seed) => {
    const world = generateWorld(seed);
    const staff = new Map<string, number>();
    for (const r of Object.values(world.residents)) {
      if (r.workplaceId) staff.set(r.workplaceId, (staff.get(r.workplaceId) ?? 0) + 1);
    }
    for (const b of Object.values(world.buildings)) {
      if (b.type === 'apartment' || b.type === 'park') continue;
      expect(staff.get(b.id) ?? 0, b.name).toBeGreaterThan(0);
    }
  });
});

describe('simulation', () => {
  it('is deterministic for the same seed', () => {
    const a = generateWorld(9);
    const b = generateWorld(9);
    run(a, 1440);
    run(b, 1440);
    expect(a).toEqual(b);
  });

  it('continues identically after a save/load round trip', () => {
    const a = generateWorld(11);
    run(a, 700);
    const b: World = JSON.parse(JSON.stringify(a));
    run(a, 900);
    run(b, 900);
    expect(b).toEqual(a);
  });

  it('keeps needs in range and places everyone somewhere valid', () => {
    const world = generateWorld(4);
    for (let i = 0; i < 1440 * 2; i++) {
      step(world);
      if (i % 37 !== 0) continue;
      for (const r of Object.values(world.residents)) {
        for (const v of Object.values(r.needs)) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(100);
        }
        const loc = r.location;
        if (loc.kind === 'building') {
          const ref = findRoom(world, loc.roomId);
          expect(ref.building.id).toBe(loc.buildingId);
          expect(ref.floor.level).toBe(loc.floor);
        } else {
          expect(isWalkable(tileAt(world.map, Math.round(loc.x), Math.round(loc.y)))).toBe(true);
        }
      }
    }
  });

  it.each([42, 2024])('seed %i: follows a daily rhythm of work, meals and sleep', (seed) => {
    const world = generateWorld(seed);
    const rs = Object.values(world.residents);
    const did = new Map(rs.map((r) => [r.id, new Set<ActionType>()]));
    let asleepAt3 = 0;
    let workingAt11 = 0;
    let shouldWorkAt11 = 0;

    for (let i = 0; i < 1440 * 2; i++) {
      step(world);
      const h = hourOf(world.time);
      for (const r of rs) {
        if (r.action && r.action.startedAt >= 0) did.get(r.id)!.add(r.action.type);
      }
      if (world.time === 1440 * 2 + 3 * 60) {
        asleepAt3 = rs.filter((r) => r.action?.type === 'sleep').length;
      }
      if (world.time === 1440 + 11 * 60) {
        const workers = rs.filter((r) => JOBS[r.jobId].workplace !== null);
        shouldWorkAt11 = workers.length;
        workingAt11 = workers.filter((r) => r.action?.type === 'work').length;
      }
      expect(h).toBeGreaterThanOrEqual(0);
    }

    for (const r of rs) {
      const acts = did.get(r.id)!;
      expect(acts.has('sleep')).toBe(true);
      expect(acts.has('eat')).toBe(true);
      if (JOBS[r.jobId].workplace !== null) expect(acts.has('work')).toBe(true);
      expect(r.needs.hunger).toBeGreaterThan(5);
    }
    expect(asleepAt3 / rs.length).toBeGreaterThan(0.9);
    expect(workingAt11 / shouldWorkAt11).toBeGreaterThan(0.8);
  });

  it('people actually walk the streets between places', () => {
    const world = generateWorld(42);
    let maxOnStreet = 0;
    for (let i = 0; i < 1440; i++) {
      step(world);
      const n = Object.values(world.residents).filter((r) => r.location.kind === 'street').length;
      maxOnStreet = Math.max(maxOnStreet, n);
    }
    expect(maxOnStreet).toBeGreaterThan(3);
  });
});

describe('architecture', () => {
  it('sim/ never touches the DOM or Canvas', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.ts')) files.push(p);
      }
    };
    walk(fileURLToPath(new URL('../src/sim', import.meta.url)));
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/\b(document|window|HTMLElement|CanvasRenderingContext2D|requestAnimationFrame)\b/);
      expect(src, f).not.toMatch(/from '\.\.\/(render|ui)\//);
      expect(src, f).not.toMatch(/Math\.random/);
    }
  });
});
