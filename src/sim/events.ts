import stories from '../data/stories.json';
import type { Rng } from './rng';
import type { GameEvent, Location, World } from './world';

/** Drama 4+ is remembered in the residents' life records. */
export const DRAMA_RECORD = 4;
/** Drama 7+ makes the city chronicle and draws the director's camera. */
export const DRAMA_CHRONICLE = 7;

export type StoryKey = keyof typeof stories;

/**
 * Record something that happened. Small things (drama 1–3) are not kept; the rest are
 * stored on the world and in every actor's life record. Returns the event, or null if dropped.
 */
export function logEvent(world: World, e: Omit<GameEvent, 'id' | 'time'>): GameEvent | null {
  if (e.drama < DRAMA_RECORD) return null;
  const event = { id: `e${world.events.length}`, time: world.time, ...e };
  world.events.push(event);
  for (const id of e.actors) world.residents[id]?.history.push(event.id);
  return event;
}

/** Log an event worded from the story templates in data/stories.json. */
export function tell(
  world: World,
  rng: Rng,
  key: StoryKey,
  actors: string[],
  where: Location | null,
  dramaBonus = 0,
  /** Extra template values, e.g. {c} for a name or an age. */
  extra: Record<string, string> = {},
): GameEvent | null {
  const story = stories[key];
  const [a, b] = actors.map((id) => world.residents[id]?.name ?? '');
  const text = rng.pick(story.text).replace(/\{(\w+)\}/g, (_, k: string) =>
    k === 'a' ? a : k === 'b' ? (b ?? '') : k === 'place' ? placeName(world, where) : (extra[k] ?? ''),
  );
  return logEvent(world, { type: key, drama: story.drama + dramaBonus, actors, where, text });
}

export function placeName(world: World, where: Location | null): string {
  if (!where) return '城裡';
  if (where.kind === 'street') return '街頭';
  return world.buildings[where.buildingId]?.name ?? '城裡';
}

/** High-drama events, newest first. */
export function chronicle(world: World, minDrama = DRAMA_CHRONICLE): GameEvent[] {
  const out: GameEvent[] = [];
  for (let i = world.events.length - 1; i >= 0; i--) if (world.events[i].drama >= minDrama) out.push(world.events[i]);
  return out;
}
