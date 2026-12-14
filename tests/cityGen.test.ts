import { describe, expect, it } from 'vitest';
import buildingData from '../src/data/buildings.json';
import { MAP_SIZE, generateWorld } from '../src/sim/cityGen';
import { Rng } from '../src/sim/rng';
import { type World, isWalkable, tileAt } from '../src/sim/world';

const SEEDS = [1, 2, 3, 42, 1234, 99999];

describe('Rng', () => {
  it('is reproducible and stays in range', () => {
    const a = new Rng(7);
    const b = new Rng(7);
    for (let i = 0; i < 1000; i++) {
      const v = a.next();
      expect(v).toBe(b.next());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    for (let i = 0; i < 1000; i++) {
      const n = a.int(3, 5);
      expect(n >= 3 && n <= 5).toBe(true);
    }
  });
});

describe('generateWorld', () => {
  it('produces the same city for the same seed', () => {
    expect(generateWorld(42)).toEqual(generateWorld(42));
  });

  it('produces different cities for different seeds', () => {
    expect(generateWorld(1)).not.toEqual(generateWorld(2));
  });

  it('survives a JSON round trip (save/load ready)', () => {
    const w = generateWorld(5);
    expect(JSON.parse(JSON.stringify(w))).toEqual(w);
  });

  it.each(SEEDS)('seed %i: map has roads and the expected size', (seed) => {
    const { map } = generateWorld(seed);
    expect(map.width).toBe(MAP_SIZE);
    expect(map.tiles).toHaveLength(MAP_SIZE * MAP_SIZE);
    expect(map.tiles.filter((t) => t === 'road').length).toBeGreaterThan(MAP_SIZE * 4);
  });

  it.each(SEEDS)('seed %i: 10–15 buildings with every type present', (seed) => {
    const buildings = Object.values(generateWorld(seed).buildings);
    expect(buildings.length).toBeGreaterThanOrEqual(10);
    expect(buildings.length).toBeLessThanOrEqual(15);
    const types = new Set(buildings.map((b) => b.type));
    for (const t of Object.keys(buildingData)) expect(types).toContain(t);
  });

  it.each(SEEDS)('seed %i: footprints are in bounds, marked, and do not overlap', (seed) => {
    const { map, buildings } = generateWorld(seed);
    const seen = new Set<string>();
    for (const b of Object.values(buildings)) {
      const { x, y, w, h } = b.footprint;
      for (let ty = y; ty < y + h; ty++) {
        for (let tx = x; tx < x + w; tx++) {
          const key = `${tx},${ty}`;
          expect(seen.has(key)).toBe(false);
          seen.add(key);
          expect(tileAt(map, tx, ty)).toBe(b.type === 'park' ? 'park' : 'building');
        }
      }
    }
  });

  it.each(SEEDS)('seed %i: every entrance is walkable and reaches a road', (seed) => {
    const world = generateWorld(seed);
    for (const b of Object.values(world.buildings)) {
      expect(isWalkable(tileAt(world.map, b.entrance.x, b.entrance.y))).toBe(true);
      expect(reachesRoad(world, b.entrance.x, b.entrance.y)).toBe(true);
    }
  });

  it.each(SEEDS)('seed %i: floors and rooms follow the building data', (seed) => {
    const specs = buildingData as Record<string, { floors: number[] }>;
    const roomIds = new Set<string>();
    for (const b of Object.values(generateWorld(seed).buildings)) {
      const [min, max] = specs[b.type].floors;
      if (max === 0) {
        expect(b.floors.map((f) => f.level)).toEqual([0]);
      } else {
        expect(b.floors.length).toBeGreaterThanOrEqual(min);
        expect(b.floors.length).toBeLessThanOrEqual(max);
        expect(b.floors.map((f) => f.level)).toEqual(b.floors.map((_, i) => i + 1));
      }
      for (const f of b.floors) {
        expect(f.rooms.length).toBeGreaterThan(0);
        for (const r of f.rooms) {
          expect(roomIds.has(r.id)).toBe(false);
          roomIds.add(r.id);
          expect(r.capacity).toBeGreaterThan(0);
        }
      }
    }
  });
});

function reachesRoad(world: World, sx: number, sy: number): boolean {
  const { map } = world;
  const seen = new Set([`${sx},${sy}`]);
  const queue = [[sx, sy]];
  while (queue.length) {
    const [x, y] = queue.shift()!;
    if (tileAt(map, x, y) === 'road') return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      const key = `${nx},${ny}`;
      if (!seen.has(key) && isWalkable(tileAt(map, nx, ny))) {
        seen.add(key);
        queue.push([nx, ny]);
      }
    }
  }
  return false;
}
