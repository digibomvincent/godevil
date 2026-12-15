import { tell } from './events';
import type { Rng } from './rng';
import { type Building, type Floor, type Id, type Resident, type Room, type World, findRoom } from './world';

export interface Unit {
  building: Building;
  floor: Floor;
  room: Room;
}

/** Everyone whose home is this unit. */
export function householdOf(world: World, roomId: Id): Resident[] {
  return Object.values(world.residents).filter((r) => r.homeRoomId === roomId);
}

/** Room left in a unit for more people. */
export function spaceIn(world: World, roomId: Id): number {
  return findRoom(world, roomId).room.capacity - householdOf(world, roomId).length;
}

/** Apartment units nobody lives in (and that are not shut by a fire). */
export function vacantUnits(world: World): Unit[] {
  const taken = new Set(Object.values(world.residents).map((r) => r.homeRoomId));
  const burning = new Set(world.incidents.filter((i) => i.type === 'fire' && i.until > world.time).flatMap((i) => i.buildingIds));
  const out: Unit[] = [];
  for (const b of Object.values(world.buildings)) {
    if (b.type !== 'apartment' || burning.has(b.id)) continue;
    for (const f of b.floors) for (const room of f.rooms) {
      if (room.purpose === 'unit' && !taken.has(room.id)) out.push({ building: b, floor: f, room });
    }
  }
  return out;
}

/** Make `roomId` this resident's home. They go there the next time they head home. */
export function moveHome(world: World, r: Resident, roomId: Id): void {
  const { building, room } = findRoom(world, roomId);
  r.homeBuildingId = building.id;
  r.homeRoomId = room.id;
  room.ownerId ??= r.id;
  if (r.jobId === 'freelancer') r.workplaceId = building.id;
}

/**
 * Find this resident a new place of their own. With nowhere free they stay put for now,
 * but unhappily: it adds to the misery that eventually makes people leave town.
 */
export function relocate(world: World, rng: Rng, r: Resident, why: string): boolean {
  const free = vacantUnits(world);
  if (free.length === 0) {
    r.misery += 3;
    return false;
  }
  const unit = rng.pick(free);
  moveHome(world, r, unit.room.id);
  tell(world, rng, 'relocate', [r.id], { kind: 'building', buildingId: unit.building.id, floor: unit.floor.level, roomId: unit.room.id }, 0, { c: why });
  return true;
}

/** Take someone out of the city for good, untangling everyone's ties to them. */
export function removeResident(world: World, id: Id): void {
  delete world.residents[id];
  for (const other of Object.values(world.residents)) {
    delete other.relations[id];
    delete other.ties[id];
    if (other.moment?.withId === id) other.moment = null;
  }
  for (const b of Object.values(world.buildings)) {
    for (const f of b.floors) for (const room of f.rooms) if (room.ownerId === id) delete room.ownerId;
  }
  delete world.player.cooldowns[`target:${id}`];
  delete world.player.touched[id];
}
