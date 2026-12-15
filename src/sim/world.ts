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
  | 'park'
  | 'school'
  | 'gym'
  | 'bar';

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

/** 0–100. Hope feeds gods; anxiety and desire feed demons. */
export interface Mood {
  happiness: number;
  stress: number;
  hope: number;
  anxiety: number;
  desire: number;
}

/** Address of a single number on a resident, e.g. 'mood.hope'. */
export type StatPath = `needs.${keyof Needs}` | `mood.${keyof Mood}`;

export type Side = 'god' | 'demon';

/** Street positions are in tile units (x, y of a tile's top-left corner). */
export type Location =
  | { kind: 'street'; x: number; y: number }
  | { kind: 'building'; buildingId: Id; floor: number; roomId: Id };

export type ActionType =
  | 'sleep' | 'eat' | 'work' | 'socialize' | 'shop' | 'relax' | 'stroll' | 'steal' | 'exercise' | 'heal';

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

/** A temporary effect left on a resident by a spell or event. */
export interface Modifier {
  /** Spell or event id. */
  source: string;
  side?: Side;
  /** Added to an action's utility score. */
  actionBias?: Partial<Record<ActionType, number>>;
  /** Stat changes applied when the resident next wakes up, then removed. */
  onWake?: Partial<Record<StatPath, number>>;
  /** Walking speed multiplier for the next trip, then removed. */
  walkSpeed?: number;
  /** Wage multiplier for the next work shift, then removed. */
  workBoost?: number;
  /** Chance (0–1) of a raise when that boosted shift ends. */
  promotionChance?: number;
  /** Extra chance (0–1) that any conversation turns into a quarrel. */
  quarrel?: number;
  expiresAt: number;
}

/** What two people are to each other; plain acquaintances have no tie, only affinity. */
export type Tie = 'family' | 'spouse' | 'partner' | 'friend' | 'enemy' | 'ex';

/** Couples: dating partners or married spouses. */
export function isCouple(tie: Tie | undefined): boolean {
  return tie === 'partner' || tie === 'spouse';
}

/** A short visible beat between people (a chat, a quarrel, falling in love). */
export interface Moment {
  kind: 'chat' | 'friend' | 'love' | 'fight' | 'sad';
  withId: Id | null;
  until: number;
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
  /** 0–100; drops with illness and injury, recovers with rest and treatment. */
  health: number;
  traits: Traits;
  mood: Mood;
  money: number;
  /** Multiplier on the job's wage (raises). */
  wageFactor: number;
  /** Affinity −100..100 toward everyone this resident has met. */
  relations: Record<Id, number>;
  /** Named relationships (symmetric). */
  ties: Record<Id, Tie>;
  /** Consecutive-ish days of misery; enough of them and the resident leaves town. */
  misery: number;
  /** When the current relationship (partner or spouse) started. */
  coupledAt?: number;
  /** What is visibly going on between this resident and someone else right now. */
  moment: Moment | null;
  location: Location;
  action: Action | null;
  /** Last time the resident weighed its options. */
  lastDecision: number;
  modifiers: Modifier[];
  /** Ids of events worth remembering (drama 4+). */
  history: Id[];
}

export interface GameEvent {
  id: Id;
  time: number;
  type: string;
  /** 1..10. */
  drama: number;
  actors: Id[];
  where: Location | null;
  text: string;
}

export interface Player {
  side: Side;
  /** 0..100; fractional while regenerating. */
  power: number;
  /** Key (spell id, or `target:<residentId>`) → time the cooldown ends. */
  cooldowns: Record<string, number>;
  /** 1–4, from the player's achievements; gates the higher spells and sets how they look. */
  rank: number;
  /** Resident → last time one of the player's spells touched them (for "your influence" achievements). */
  touched: Record<Id, number>;
}

/** The player showing themselves in the city for a little while (the 顯靈 spells). */
export interface Apparition {
  id: Id;
  side: Side;
  rank: number;
  /** Who they appeared to. */
  residentId: Id;
  where: Location;
  start: number;
  until: number;
}

/** Something happening to the city or a building for a while (fire, blackout, typhoon). */
export interface Incident {
  id: Id;
  type: 'fire' | 'blackout' | 'typhoon';
  /** Buildings affected (closed, or dark in a blackout); empty for the whole city. */
  buildingIds: Id[];
  start: number;
  until: number;
}

export interface World {
  /** In-game minutes since day 1 00:00. */
  time: number;
  seed: number;
  rngState: number;
  map: TileMap;
  buildings: Record<Id, Building>;
  residents: Record<Id, Resident>;
  events: GameEvent[];
  /** Ongoing incidents (removed when they end). */
  incidents: Incident[];
  /** Counter for new resident ids (newborns, newcomers). */
  nextId: number;
  /** The player showing themselves right now. */
  apparitions: Apparition[];
  player: Player;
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

export function getStat(r: Resident, path: StatPath): number {
  const [group, key] = path.split('.') as ['needs' | 'mood', string];
  return (r[group] as unknown as Record<string, number>)[key];
}

export function addStat(r: Resident, path: StatPath, delta: number): void {
  const [group, key] = path.split('.') as ['needs' | 'mood', string];
  const obj = r[group] as unknown as Record<string, number>;
  obj[key] = clamp(obj[key] + delta);
}

/**
 * Whether a building is shut by something happening in the city (a fire, a blackout, a typhoon).
 * Lives here, with the world data, so actions and rendering can both ask.
 */
export function isClosed(world: World, b: Building): boolean {
  for (const i of world.incidents) {
    if (i.until <= world.time) continue;
    // A blackout darkens homes but people can still live in them; the hospital has a generator.
    if (i.buildingIds.includes(b.id)) {
      if (i.type === 'blackout' && (b.type === 'apartment' || b.type === 'hospital')) continue;
      return true;
    }
    if (i.type === 'typhoon' && b.type !== 'apartment' && b.type !== 'hospital' && b.type !== 'police') return true;
  }
  return false;
}
