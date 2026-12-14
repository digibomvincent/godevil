import buildingData from '../data/buildings.json';
import roomData from '../data/rooms.json';
import { generateResidents } from './population';
import { Rng } from './rng';
import {
  type Building,
  type BuildingType,
  type Floor,
  type Rect,
  type Side,
  type TileMap,
  type World,
  setTile,
  tileAt,
} from './world';

interface BuildingSpec {
  name: string;
  floors: [number, number];
  size: [number, number];
  ground: string[];
  upper: string[];
  top: string[];
}

const SPECS = buildingData as unknown as Record<BuildingType, BuildingSpec>;
const ROOMS = roomData as Record<string, { name: string; capacity: number }>;

/** Layout: roads between blocks, a sidewalk ring around each block, a lot inside. */
export const ROAD = 2;
export const SIDEWALK = 1;
export const LOT = 8;
export const BLOCKS = 4;
const PERIOD = LOT + SIDEWALK * 2 + ROAD;
export const MAP_SIZE = ROAD + BLOCKS * PERIOD;
export const RESIDENT_COUNT = 50;

/** Types every city gets, plus a few random extras to reach 13–15 buildings. */
const REQUIRED: BuildingType[] = [
  'apartment', 'apartment', 'apartment', 'apartment',
  'office', 'office',
  'shop', 'shop',
  'restaurant', 'restaurant',
  'hospital', 'police', 'park',
];
const EXTRAS: BuildingType[] = ['apartment', 'office', 'shop', 'restaurant'];

/** Top-left tile of a block's lot. */
export function lotOrigin(bx: number, by: number): { x: number; y: number } {
  return {
    x: ROAD + bx * PERIOD + SIDEWALK,
    y: ROAD + by * PERIOD + SIDEWALK,
  };
}

export const START_POWER = 30;

export function generateWorld(seed: number, side: Side = 'god'): World {
  const rng = new Rng(seed);
  const map = buildMap();

  const types = REQUIRED.concat(
    Array.from({ length: rng.int(0, 2) }, () => rng.pick(EXTRAS)),
  );
  const blocks = rng.shuffle(
    Array.from({ length: BLOCKS * BLOCKS }, (_, i) => ({ bx: i % BLOCKS, by: Math.floor(i / BLOCKS) })),
  );

  const buildings: Record<string, Building> = {};
  const counters: Partial<Record<BuildingType, number>> = {};
  types.forEach((type, i) => {
    const { bx, by } = blocks[i];
    const n = (counters[type] = (counters[type] ?? 0) + 1);
    const id = `b${i}`;
    buildings[id] = placeBuilding(rng, map, id, type, `${SPECS[type].name} ${n} 號`, bx, by);
  });

  /** The city wakes up at 06:00 on day 1. */
  const time = 6 * 60;
  const residents = generateResidents(buildings, rng, time, RESIDENT_COUNT);
  return {
    time, seed, rngState: rng.getState(), map, buildings, residents,
    events: [],
    player: { side, power: START_POWER, cooldowns: {} },
  };
}

function buildMap(): TileMap {
  const map: TileMap = {
    width: MAP_SIZE,
    height: MAP_SIZE,
    tiles: new Array(MAP_SIZE * MAP_SIZE).fill('road'),
  };
  for (let by = 0; by < BLOCKS; by++) {
    for (let bx = 0; bx < BLOCKS; bx++) {
      const o = lotOrigin(bx, by);
      for (let y = o.y - SIDEWALK; y < o.y + LOT + SIDEWALK; y++) {
        for (let x = o.x - SIDEWALK; x < o.x + LOT + SIDEWALK; x++) {
          const inLot = x >= o.x && x < o.x + LOT && y >= o.y && y < o.y + LOT;
          setTile(map, x, y, inLot ? 'empty' : 'sidewalk');
        }
      }
    }
  }
  return map;
}

function placeBuilding(
  rng: Rng,
  map: TileMap,
  id: string,
  type: BuildingType,
  name: string,
  bx: number,
  by: number,
): Building {
  const spec = SPECS[type];
  const o = lotOrigin(bx, by);
  const w = rng.int(spec.size[0], spec.size[1]);
  const h = rng.int(spec.size[0], spec.size[1]);
  const footprint: Rect = {
    x: o.x + rng.int(0, LOT - w),
    y: o.y + rng.int(0, LOT - h),
    w,
    h,
  };

  const fill = type === 'park' ? 'park' : 'building';
  for (let y = footprint.y; y < footprint.y + h; y++) {
    for (let x = footprint.x; x < footprint.x + w; x++) setTile(map, x, y, fill);
  }

  const entrance = type === 'park'
    ? { x: footprint.x + Math.floor(w / 2), y: footprint.y + h }
    : makeEntrance(rng, map, footprint);

  return { id, type, name, footprint, entrance, floors: makeFloors(rng, id, spec) };
}

/**
 * Pick a side of the footprint and lay a footpath from the door straight out
 * to the block's sidewalk ring, so every entrance connects to the street.
 */
function makeEntrance(rng: Rng, map: TileMap, f: Rect): { x: number; y: number } {
  const sides = rng.shuffle([
    { dx: 0, dy: 1, x: f.x + Math.floor(f.w / 2), y: f.y + f.h },
    { dx: 0, dy: -1, x: f.x + Math.floor(f.w / 2), y: f.y - 1 },
    { dx: 1, dy: 0, x: f.x + f.w, y: f.y + Math.floor(f.h / 2) },
    { dx: -1, dy: 0, x: f.x - 1, y: f.y + Math.floor(f.h / 2) },
  ]);
  for (const s of sides) {
    let x = s.x;
    let y = s.y;
    const path: { x: number; y: number }[] = [];
    while (tileAt(map, x, y) === 'empty') {
      path.push({ x, y });
      x += s.dx;
      y += s.dy;
    }
    if (tileAt(map, x, y) !== 'sidewalk') continue;
    for (const p of path) setTile(map, p.x, p.y, 'sidewalk');
    return { x: s.x, y: s.y };
  }
  throw new Error('No side of the building reaches the sidewalk');
}

function makeFloors(rng: Rng, buildingId: string, spec: BuildingSpec): Floor[] {
  const room = (level: number, i: number, purpose: string) => ({
    id: `${buildingId}-f${level}-r${i}`,
    purpose,
    capacity: ROOMS[purpose]?.capacity ?? 4,
  });

  const count = rng.int(spec.floors[0], spec.floors[1]);
  if (count === 0) {
    return [{ level: 0, rooms: spec.ground.map((p, i) => room(0, i, p)) }];
  }

  const floors: Floor[] = [];
  for (let level = 1; level <= count; level++) {
    let purposes = level === 1 ? spec.ground : spec.upper;
    if (level === count && level > 1 && spec.top.length > 0) purposes = spec.top;
    floors.push({ level, rooms: purposes.map((p, i) => room(level, i, p)) });
  }
  return floors;
}
