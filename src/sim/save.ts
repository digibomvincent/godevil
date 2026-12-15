import type { Resident, World } from './world';

/** Bump when the shape of World changes; add a step to `migrate` for the old shape. */
export const SAVE_VERSION = 1;

/** What goes into a save file: the whole world plus a few facts for the slot list. */
export interface SaveFile {
  game: 'godevil';
  version: number;
  /** Real-world time of saving (ms since epoch), filled in by the caller. */
  savedAt: number;
  world: World;
}

/** A short description of a save for menus, readable without loading the world. */
export interface SaveSummary {
  savedAt: number;
  time: number;
  population: number;
  side: World['player']['side'];
  seed: number;
}

export function serialize(world: World, savedAt: number): string {
  const file: SaveFile = { game: 'godevil', version: SAVE_VERSION, savedAt, world };
  return JSON.stringify(file);
}

export function summarize(world: World, savedAt: number): SaveSummary {
  return {
    savedAt,
    time: world.time,
    population: Object.keys(world.residents).length,
    side: world.player.side,
    seed: world.seed,
  };
}

/** Parse a save (or a bare world from an older build) and bring it up to date. Throws a readable error. */
export function deserialize(text: string): { world: World; savedAt: number } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('不是有效的存檔檔案（JSON 格式錯誤）');
  }
  if (!isObject(data)) throw new Error('不是有效的存檔檔案');
  const wrapped = data.game === 'godevil' && isObject(data.world);
  const version = wrapped && typeof data.version === 'number' ? data.version : 0;
  if (version > SAVE_VERSION) throw new Error('這個存檔來自較新的版本，請更新遊戲後再讀取');
  const world = (wrapped ? data.world : data) as Record<string, unknown>;
  if (
    typeof world.time !== 'number' ||
    !isObject(world.map) ||
    !isObject(world.buildings) ||
    !isObject(world.residents) ||
    !isObject(world.player)
  ) {
    throw new Error('存檔內容不完整，無法讀取');
  }
  const savedAt = wrapped && typeof data.savedAt === 'number' ? data.savedAt : 0;
  return { world: migrate(world as unknown as World), savedAt };
}

/** Fill in anything a save from an earlier version lacks, so the simulation can run on it. */
export function migrate(world: World): World {
  world.events ??= [];
  world.incidents ??= [];
  world.rngState ??= world.seed ?? 1;
  world.player.cooldowns ??= {};
  world.player.rank ??= 1;
  world.player.touched ??= {};
  world.apparitions ??= [];
  for (const r of Object.values(world.residents)) migrateResident(r);
  if (typeof world.nextId !== 'number') {
    // Past every numeric resident id, so new people never reuse one.
    const ids = Object.keys(world.residents).map((id) => Number(id.replace(/\D/g, '')) || 0);
    world.nextId = Math.max(ids.length, ...ids.map((n) => n + 1));
  }
  return world;
}

function migrateResident(r: Resident): void {
  r.health ??= 100;
  r.misery ??= 0;
  r.relations ??= {};
  r.ties ??= {};
  r.moment ??= null;
  r.modifiers ??= [];
  r.history ??= [];
  r.wageFactor ??= 1;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
