export type Id = string;

export type Tile = 'road' | 'sidewalk' | 'building' | 'park' | 'empty';

/** Row-major grid; tiles[y * width + x]. Each tile is about 10 m. */
export interface TileMap {
  width: number;
  height: number;
  tiles: Tile[];
}

export type BuildingType =
  | 'apartment'
  | 'office'
  | 'shop'
  | 'restaurant'
  | 'hospital'
  | 'police'
  | 'park';

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Room {
  id: Id;
  purpose: string;
  capacity: number;
  ownerId?: Id;
}

/** level 1 is the ground floor; parks have a single outdoor level 0. */
export interface Floor {
  level: number;
  rooms: Room[];
}

export interface Building {
  id: Id;
  type: BuildingType;
  name: string;
  footprint: Rect;
  /** Walkable tile just outside the footprint where people enter. */
  entrance: Point;
  floors: Floor[];
}

/** 0–100; 100 means fully satisfied (hunger 100 = full). */
export interface Needs {
  hunger: number;
  energy: number;
  social: number;
  safety: number;
  fun: number;
}

/** −1 to +1. */
export interface Traits {
  diligence: number;
  kindness: number;
  courage: number;
  faith: number;
  desire: number;
}

/** 0–100. */
export interface Mood {
  happiness: number;
  stress: number;
  hope: number;
  anxiety: number;
}

/** Street positions are in tile units (x, y of a tile's top-left corner). */
export type Location =
  | { kind: 'street'; x: number; y: number }
  | { kind: 'building'; buildingId: Id; floor: number; roomId: Id };

export type ActionType = 'sleep' | 'eat' | 'work' | 'socialize' | 'shop' | 'relax' | 'stroll';

/** Steps still to take before (and including) doing the action. */
export type Step =
  | { kind: 'stairs'; toFloor: number; left: number }
  | { kind: 'exit' }
  | { kind: 'walk'; path: Point[]; progress: number }
  | { kind: 'enter' }
  | { kind: 'do' };

export interface Action {
  type: ActionType;
  label: string;
  buildingId: Id;
  floor: number;
  roomId: Id;
  /** Money paid when the action starts. */
  cost: number;
  /** Minutes of doing, or null when the action ends on a condition (sleep, work). */
  duration: number | null;
  steps: Step[];
  /** Time the 'do' step began, or -1 while still on the way. */
  startedAt: number;
}

export interface Modifier {
  /** Spell or event id. */
  source: string;
  stat?: string;
  /** Added to an action's utility score. */
  actionBias?: Partial<Record<ActionType, number>>;
  expiresAt: number;
}

export interface Resident {
  id: Id;
  name: string;
  age: number;
  jobId: string;
  workplaceId: Id | null;
  homeBuildingId: Id;
  homeRoomId: Id;
  needs: Needs;
  traits: Traits;
  mood: Mood;
  money: number;
  /** Affinity −100..100. */
  relations: Record<Id, number>;
  location: Location;
  action: Action | null;
  /** Last time the resident weighed its options. */
  lastDecision: number;
  modifiers: Modifier[];
  /** Event ids. */
  history: Id[];
}

export interface World {
  /** In-game minutes since day 1 00:00. */
  time: number;
  seed: number;
  rngState: number;
  map: TileMap;
  buildings: Record<Id, Building>;
  residents: Record<Id, Resident>;
}

export function tileAt(map: TileMap, x: number, y: number): Tile | undefined {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return undefined;
  return map.tiles[y * map.width + x];
}

export function setTile(map: TileMap, x: number, y: number, tile: Tile): void {
  map.tiles[y * map.width + x] = tile;
}

export function isWalkable(tile: Tile | undefined): boolean {
  return tile === 'road' || tile === 'sidewalk' || tile === 'park' || tile === 'empty';
}

export interface RoomRef {
  building: Building;
  floor: Floor;
  room: Room;
}

const roomIndexCache = new WeakMap<Record<Id, Building>, Map<Id, RoomRef>>();

/** Look up a room by id (index is built once per buildings record). */
export function findRoom(world: World, roomId: Id): RoomRef {
  let index = roomIndexCache.get(world.buildings);
  if (!index) {
    index = new Map();
    for (const building of Object.values(world.buildings)) {
      for (const floor of building.floors) {
        for (const room of floor.rooms) index.set(room.id, { building, floor, room });
      }
    }
    roomIndexCache.set(world.buildings, index);
  }
  const ref = index.get(roomId);
  if (!ref) throw new Error(`Unknown room ${roomId}`);
  return ref;
}

export function clamp(v: number, min = 0, max = 100): number {
  return v < min ? min : v > max ? max : v;
}
