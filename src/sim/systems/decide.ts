import { ACTIONS, type Option } from '../actions';
import { findPath } from '../path';
import type { Rng } from '../rng';
import { hourOf } from '../time';
import { type Action, type ActionType, type Resident, type Step, type World, findRoom } from '../world';

/** Minutes between reconsidering a running action. */
const RECONSIDER_EVERY = 10;
/** A new option must beat the current one by this much to interrupt it. */
const SWITCH_MARGIN = 0.3;

interface Scored {
  option: Option;
  score: number;
}

/**
 * Utility AI: score(a) = urgency × trait weight × distance discount + spell bias.
 * Residents only decide when idle, done, or every few minutes while doing something.
 */
export function decide(world: World, r: Resident, rng: Rng): void {
  const a = r.action;
  const hour = hourOf(world.time);
  if (a && a.startedAt < 0) return; // still on the way

  let current: number | null = null;
  if (a) {
    if (!isDone(world, r, a, hour)) {
      if (world.time - r.lastDecision < RECONSIDER_EVERY) return;
      current = scoreOf(world, r, a.type, hour, 1);
    } else {
      ACTIONS[a.type].finish?.(world, r, rng);
      r.action = null;
    }
  }

  r.lastDecision = world.time;
  const best = bestOption(world, r, hour, rng);
  if (!best) return;
  if (current !== null) {
    if (best.score <= current + SWITCH_MARGIN) return;
    if (best.option.type === a!.type && best.option.buildingId === a!.buildingId) return;
    // Interrupted: some actions still wrap up (e.g. a boosted shift).
    if (a!.type === 'sleep' || a!.type === 'work') ACTIONS[a!.type].finish?.(world, r, rng);
  }
  r.action = plan(world, r, best.option);
}

function isDone(world: World, r: Resident, a: Action, hour: number): boolean {
  if (a.duration !== null) return world.time - a.startedAt >= a.duration;
  return ACTIONS[a.type].done?.(world, r, hour) ?? true;
}

function scoreOf(world: World, r: Resident, type: ActionType, hour: number, distanceFactor: number): number {
  const def = ACTIONS[type];
  let bias = 0;
  for (const m of r.modifiers) {
    if (m.expiresAt > world.time) bias += m.actionBias?.[type] ?? 0;
  }
  return def.urgency(r, hour, world) * def.weight(r) * distanceFactor + bias;
}

function bestOption(world: World, r: Resident, hour: number, rng: Rng): Scored | null {
  const here = position(world, r);
  let best: Scored | null = null;
  for (const type of Object.keys(ACTIONS) as ActionType[]) {
    for (const option of ACTIONS[type].options(world, r, hour)) {
      if (option.cost > 0 && r.money < option.cost) continue;
      // Little children stay home (unless they need a doctor).
      if (r.age < 6 && option.buildingId !== r.homeBuildingId && type !== 'heal') continue;
      const b = world.buildings[option.buildingId];
      const dist = Math.abs(b.entrance.x - here.x) + Math.abs(b.entrance.y - here.y);
      const sameBuilding = r.location.kind === 'building' && r.location.buildingId === b.id;
      const distance = sameBuilding ? 1 : 1 / (1 + dist / 120);
      const thrift = option.cost > 10 && r.money < 300 ? 0.6 : 1;
      const noise = 0.92 + rng.next() * 0.16;
      const score = (scoreOf(world, r, type, hour, distance) + (option.bonus ?? 0) * distance) * thrift * noise;
      if (!best || score > best.score) best = { option, score };
    }
  }
  return best;
}

function position(world: World, r: Resident): { x: number; y: number } {
  const loc = r.location;
  if (loc.kind === 'street') return { x: Math.round(loc.x), y: Math.round(loc.y) };
  return world.buildings[loc.buildingId].entrance;
}

/** Pick a matching room: the emptiest for most things, the liveliest (not full) for socialising. */
function chooseRoom(world: World, r: Resident, option: Option): { roomId: string; floor: number } {
  if (option.roomId) return { roomId: option.roomId, floor: findRoom(world, option.roomId).floor.level };
  const b = world.buildings[option.buildingId];
  const counts = new Map<string, number>();
  for (const other of Object.values(world.residents)) {
    const id = other.action?.roomId;
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  let best: { roomId: string; floor: number; load: number } | null = null;
  for (const f of b.floors) {
    for (const room of f.rooms) {
      if (!option.purposes.includes(room.purpose)) continue;
      // Tiny per-person tie-break spreads people over equally empty rooms and floors.
      const n = counts.get(room.id) ?? 0;
      const crowd = option.type === 'socialize' ? (n >= room.capacity ? 9 : -n / room.capacity) : n / room.capacity;
      const load = crowd + spread(r.id, room.id) * 0.2;
      if (!best || load < best.load) best = { roomId: room.id, floor: f.level, load };
    }
  }
  if (!best) throw new Error(`${b.name} has no room for ${option.purposes.join('/')}`);
  return best;
}

/** Deterministic 0–1 value from two ids. */
function spread(a: string, b: string): number {
  let h = 2166136261;
  for (const ch of a + '|' + b) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

function stairs(from: number, to: number): Step[] {
  if (from === to) return [];
  return [{ kind: 'stairs', toFloor: to, left: Math.max(1, Math.ceil(Math.abs(to - from) / 4)) }];
}

/** Turn a chosen option into the steps to get there and do it. */
export function plan(world: World, r: Resident, option: Option): Action {
  const target = world.buildings[option.buildingId];
  const { roomId, floor } = chooseRoom(world, r, option);
  const steps: Step[] = [];
  const loc = r.location;
  const groundLevel = target.floors[0].level;

  if (loc.kind === 'building' && loc.buildingId === target.id) {
    steps.push(...stairs(loc.floor, floor));
  } else {
    let from = position(world, r);
    if (loc.kind === 'building') {
      steps.push(...stairs(loc.floor, world.buildings[loc.buildingId].floors[0].level), { kind: 'exit' });
      from = world.buildings[loc.buildingId].entrance;
    }
    const path = findPath(world.map, from, target.entrance);
    if (path && path.length > 1) steps.push({ kind: 'walk', path, progress: 0 });
    steps.push({ kind: 'enter' }, ...stairs(groundLevel, floor));
  }
  steps.push({ kind: 'do' });

  return {
    type: option.type,
    label: option.label,
    buildingId: target.id,
    floor,
    roomId,
    cost: option.cost,
    duration: option.duration,
    steps,
    startedAt: -1,
  };
}
