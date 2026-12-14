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
  entrance: { x: number; y: number };
  floors: Floor[];
}

export interface World {
  /** In-game minutes since start. */
  time: number;
  seed: number;
  rngState: number;
  map: TileMap;
  buildings: Record<Id, Building>;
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
