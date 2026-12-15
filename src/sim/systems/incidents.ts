import incidentData from '../../data/incidents.json';
import { tell } from '../events';
import { householdOf, moveHome, spaceIn, vacantUnits } from '../homes';
import type { Rng } from '../rng';
import { hourOf, inHours, isWeekend, seasonOf } from '../time';
import {
  type Building, type Id, type Incident, type Location, type Resident, type StatPath, type World, addStat,
} from '../world';

type Stats = Partial<Record<StatPath, number>>;

interface Lasting {
  name: string;
  icon: string;
  chancePerHour: number;
  duration: [number, number];
  seasons?: string[];
  /** Stat changes for people inside the affected buildings (or everyone, for the city). */
  occupants: Stats;
  /** Stat changes for everyone in the city: news travels. */
  everyone: Stats;
}

export const INCIDENTS = incidentData as unknown as {
  fire: Lasting & { injuryChance: number; injury: [number, number] };
  blackout: Lasting & { radius: number };
  typhoon: Lasting;
  market: {
    name: string;
    icon: string;
    chancePerHour: number;
    hours: [number, number];
    weekdaysOnly: boolean;
    swing: [number, number];
    minMoney: number;
    up: Stats;
    down: Stats;
  };
};

export type IncidentType = Incident['type'] | 'market';

/** Incidents still going on now. */
export function activeIncidents(world: World): Incident[] {
  return world.incidents.filter((i) => i.until > world.time);
}

export function incidentAt(world: World, buildingId: Id, type?: Incident['type']): Incident | null {
  return activeIncidents(world).find((i) => i.buildingIds.includes(buildingId) && (!type || i.type === type)) ?? null;
}

export function typhoonNow(world: World): boolean {
  return activeIncidents(world).some((i) => i.type === 'typhoon');
}

/** Every game hour: end incidents that are over, and maybe start a new one. */
export function hourlyIncidents(world: World, rng: Rng): void {
  endIncidents(world, rng);
  const roll = (chance: number) => rng.next() < chance;
  if (roll(INCIDENTS.fire.chancePerHour)) startIncident(world, rng, 'fire');
  if (roll(INCIDENTS.blackout.chancePerHour)) startIncident(world, rng, 'blackout');
  if (typhoonSeason(world) && roll(INCIDENTS.typhoon.chancePerHour)) startIncident(world, rng, 'typhoon');
  if (marketOpen(world) && roll(INCIDENTS.market.chancePerHour)) startIncident(world, rng, 'market');
}

/** Typhoons come in summer, at most one at a time and one per summer. */
function typhoonSeason(world: World): boolean {
  if (!INCIDENTS.typhoon.seasons?.includes(seasonOf(world.time)) || typhoonNow(world)) return false;
  const seasonStart = world.time - (world.time % (7 * 1440));
  return !world.events.some((e) => e.type === 'typhoon' && e.time >= seasonStart);
}

function marketOpen(world: World): boolean {
  const m = INCIDENTS.market;
  return (!m.weekdaysOnly || !isWeekend(world.time)) && inHours(hourOf(world.time), m.hours[0], m.hours[1]);
}

/** Start an incident now. Returns the incident (null for the instant market swing or if nothing fits). */
export function startIncident(world: World, rng: Rng, type: IncidentType, at?: Id): Incident | null {
  switch (type) {
    case 'fire':
      return fire(world, rng, at);
    case 'blackout':
      return blackout(world, rng, at);
    case 'typhoon':
      return typhoon(world, rng);
    case 'market':
      market(world, rng);
      return null;
  }
}

function record(world: World, rng: Rng, type: Incident['type'], buildingIds: Id[]): Incident {
  const [min, max] = INCIDENTS[type].duration;
  const inc: Incident = { id: `i${world.nextId++}`, type, buildingIds, start: world.time, until: world.time + rng.int(min, max) };
  world.incidents.push(inc);
  return inc;
}

function lobby(b: Building): Location {
  const f = b.floors[0];
  return { kind: 'building', buildingId: b.id, floor: f.level, roomId: f.rooms[0].id };
}

function inside(world: World, ids: Id[]): Resident[] {
  return Object.values(world.residents).filter((r) => r.location.kind === 'building' && ids.includes(r.location.buildingId));
}

function apply(r: Resident, stats: Stats): void {
  for (const [k, v] of Object.entries(stats) as [StatPath, number][]) addStat(r, k, v);
}

/** People heading to (or busy in) a building that just shut: they will think again. */
function turnAway(world: World, ids: Id[]): void {
  for (const r of Object.values(world.residents)) {
    const a = r.action;
    if (!a || !ids.includes(a.buildingId)) continue;
    const b = world.buildings[a.buildingId];
    // Going home through a blackout is fine.
    if (b.type === 'apartment' && world.incidents.every((i) => i.type !== 'fire' || !i.buildingIds.includes(b.id))) continue;
    r.action = null;
  }
}

// ---------------------------------------------------------------- fire

function fire(world: World, rng: Rng, at?: Id): Incident | null {
  const candidates = Object.values(world.buildings).filter((b) => b.type !== 'park' && !incidentAt(world, b.id, 'fire'));
  const b = at ? world.buildings[at] : candidates.length ? rng.pick(candidates) : null;
  if (!b) return null;
  const inc = record(world, rng, 'fire', [b.id]);
  tell(world, rng, 'fire', [], lobby(b));
  const cfg = INCIDENTS.fire;
  let hurt = false;
  for (const r of inside(world, [b.id])) {
    apply(r, cfg.occupants);
    // Everyone runs out into the street.
    r.location = { kind: 'street', x: b.entrance.x, y: b.entrance.y };
    r.action = null;
    if (rng.next() < cfg.injuryChance) {
      r.health = Math.max(5, r.health - rng.int(cfg.injury[0], cfg.injury[1]));
      if (!hurt) tell(world, rng, 'fireHurt', [r.id], lobby(b));
      hurt = true;
    }
  }
  for (const r of Object.values(world.residents)) apply(r, cfg.everyone);
  turnAway(world, [b.id]);
  if (b.type === 'apartment') rehouse(world, rng, b);
  return inc;
}

/** Families burned out of their flats find somewhere else: an empty flat, or a corner with room to spare. */
function rehouse(world: World, rng: Rng, b: Building): void {
  const homes = new Set(Object.values(world.residents).filter((r) => r.homeBuildingId === b.id).map((r) => r.homeRoomId));
  for (const roomId of homes) {
    const family = householdOf(world, roomId);
    const free = vacantUnits(world);
    let target: Id | null = free.length ? rng.pick(free).room.id : null;
    if (!target) {
      for (const other of Object.values(world.buildings)) {
        if (other.type !== 'apartment' || other.id === b.id || incidentAt(world, other.id, 'fire')) continue;
        for (const f of other.floors) for (const room of f.rooms) {
          if (!target && room.purpose === 'unit' && spaceIn(world, room.id) >= family.length) target = room.id;
        }
      }
    }
    if (!target) {
      for (const r of family) r.misery += 2;
      continue;
    }
    for (const r of family) {
      moveHome(world, r, target);
      addStat(r, 'mood.happiness', -15);
    }
    const ref = Object.values(world.buildings).find((x) => x.floors.some((f) => f.rooms.some((room) => room.id === target)))!;
    const floor = ref.floors.find((f) => f.rooms.some((room) => room.id === target))!;
    tell(world, rng, 'relocate', [family[0].id], { kind: 'building', buildingId: ref.id, floor: floor.level, roomId: target }, 0, {
      c: '家裡失火',
    });
  }
}

// ---------------------------------------------------------------- blackout

function blackout(world: World, rng: Rng, at?: Id): Incident | null {
  const all = Object.values(world.buildings);
  const centre = at ? world.buildings[at] : rng.pick(all);
  const radius = INCIDENTS.blackout.radius;
  const near = all.filter(
    (b) =>
      Math.abs(b.entrance.x - centre.entrance.x) + Math.abs(b.entrance.y - centre.entrance.y) <= radius &&
      b.type !== 'park' &&
      !incidentAt(world, b.id, 'blackout'),
  );
  if (near.length === 0) return null;
  const ids = near.map((b) => b.id);
  const inc = record(world, rng, 'blackout', ids);
  tell(world, rng, 'blackout', [], lobby(centre));
  for (const r of inside(world, ids)) apply(r, INCIDENTS.blackout.occupants);
  turnAway(world, ids);
  return inc;
}

// ---------------------------------------------------------------- typhoon

function typhoon(world: World, rng: Rng): Incident | null {
  if (typhoonNow(world)) return null;
  const inc = record(world, rng, 'typhoon', []);
  tell(world, rng, 'typhoon', [], null);
  for (const r of Object.values(world.residents)) apply(r, INCIDENTS.typhoon.everyone);
  const shut = Object.values(world.buildings)
    .filter((b) => b.type !== 'apartment' && b.type !== 'hospital' && b.type !== 'police')
    .map((b) => b.id);
  turnAway(world, shut);
  return inc;
}

// ---------------------------------------------------------------- market

/** The market jumps or slumps: savings grow or shrink, and so do moods. */
function market(world: World, rng: Rng): void {
  const m = INCIDENTS.market;
  const up = rng.next() < 0.5;
  const pct = rng.int(m.swing[0], m.swing[1]);
  for (const r of Object.values(world.residents)) {
    if (r.money < m.minMoney) continue;
    // Office workers and freelancers have more of their money in stocks.
    const exposure = r.jobId === 'office_worker' || r.jobId === 'freelancer' ? 1.5 : 1;
    r.money = Math.round(r.money * (1 + ((up ? 1 : -1) * pct * exposure) / 100));
    apply(r, up ? m.up : m.down);
  }
  tell(world, rng, up ? 'marketUp' : 'marketDown', [], null, 0, { c: String(pct) });
}

// ---------------------------------------------------------------- ending

function endIncidents(world: World, rng: Rng): void {
  const over = world.incidents.filter((i) => i.until <= world.time);
  if (over.length === 0) return;
  world.incidents = world.incidents.filter((i) => i.until > world.time);
  for (const i of over) {
    const b = world.buildings[i.buildingIds[0]];
    if (i.type === 'fire') tell(world, rng, 'fireOut', [], lobby(b));
    else if (i.type === 'blackout') tell(world, rng, 'powerBack', [], lobby(b));
    else tell(world, rng, 'typhoonOver', [], null);
  }
}
