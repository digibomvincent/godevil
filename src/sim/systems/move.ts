import { pathLength, pointAlong } from '../path';
import type { Resident, World } from '../world';

/** Tiles walked per game minute (~60 m/min). */
export const WALK_SPEED = 6;

/** Tiles per minute for this resident (spells can hurry them along). */
export function walkSpeedOf(r: Resident): number {
  let f = 1;
  for (const m of r.modifiers) if (m.walkSpeed) f = Math.max(f, m.walkSpeed);
  return WALK_SPEED * f;
}

/** Pick the room someone stands in while on a given floor of a building on the way somewhere. */
function transitRoom(world: World, buildingId: string, floor: number): string {
  const f = world.buildings[buildingId].floors.find((fl) => fl.level === floor);
  if (!f) throw new Error(`${buildingId} has no floor ${floor}`);
  const room =
    f.rooms.find((rm) => rm.purpose === 'stairwell') ?? f.rooms.find((rm) => rm.purpose === 'lobby') ?? f.rooms[0];
  return room.id;
}

/** Work through the current action's steps for one game minute. */
export function advance(world: World, r: Resident): void {
  const a = r.action;
  if (!a) return;
  // Instant steps (exit, enter) chain within the minute; timed ones end it.
  for (let guard = 0; guard < 8; guard++) {
    const step = a.steps[0];
    switch (step.kind) {
      case 'stairs': {
        const loc = r.location;
        if (loc.kind !== 'building') { a.steps.shift(); continue; }
        loc.roomId = transitRoom(world, loc.buildingId, loc.floor);
        step.left -= 1;
        if (step.left <= 0) {
          loc.floor = step.toFloor;
          loc.roomId = transitRoom(world, loc.buildingId, step.toFloor);
          a.steps.shift();
        }
        return;
      }
      case 'exit': {
        const loc = r.location;
        if (loc.kind === 'building') {
          const e = world.buildings[loc.buildingId].entrance;
          r.location = { kind: 'street', x: e.x, y: e.y };
        }
        a.steps.shift();
        continue;
      }
      case 'walk': {
        step.progress = Math.min(pathLength(step.path), step.progress + walkSpeedOf(r));
        const p = pointAlong(step.path, step.progress);
        r.location = { kind: 'street', x: p.x, y: p.y };
        if (step.progress >= pathLength(step.path)) {
          // A hurried trip is over.
          r.modifiers = r.modifiers.filter((m) => !m.walkSpeed);
          a.steps.shift();
          continue;
        }
        return;
      }
      case 'enter': {
        const b = world.buildings[a.buildingId];
        const ground = b.floors[0];
        const roomId = ground.level === a.floor ? a.roomId : transitRoom(world, b.id, ground.level);
        r.location = { kind: 'building', buildingId: b.id, floor: ground.level, roomId };
        a.steps.shift();
        continue;
      }
      case 'do': {
        r.location = { kind: 'building', buildingId: a.buildingId, floor: a.floor, roomId: a.roomId };
        if (a.startedAt < 0) {
          a.startedAt = world.time;
          r.money -= a.cost;
        }
        return;
      }
    }
  }
}
