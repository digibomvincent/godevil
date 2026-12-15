import buildingData from '../data/buildings.json';
import { jobOf } from './jobs';
import type { Rng } from './rng';
import { hourOf, inHours } from './time';
import {
  type ActionType, type Building, type BuildingType, type Id, type Needs, type Resident, type StatPath, type World,
  addStat,
} from './world';
import { logEvent } from './events';

/** A concrete place and terms for doing an action. */
export interface Option {
  type: ActionType;
  label: string;
  buildingId: Id;
  /** A specific room, or any room with one of these purposes. */
  roomId?: Id;
  purposes: string[];
  cost: number;
  duration: number | null;
  /** Added to the score (scaled by distance), e.g. for joining a friend. */
  bonus?: number;
}

export interface ActionDef {
  icon: string;
  /** How pressing this is right now, roughly 0–1.5, before traits and distance. */
  urgency(r: Resident, hour: number): number;
  /** Personality multiplier, around 1. */
  weight(r: Resident): number;
  /** Need changes per minute while doing it. */
  perMinute: Partial<Needs>;
  options(world: World, r: Resident, hour: number): Option[];
  /** Condition-based end (timed actions end on duration instead). */
  done?(world: World, r: Resident, hour: number): boolean;
  /** Runs once when the resident finishes doing it. */
  finish?(world: World, r: Resident, rng: Rng): void;
}

/** Apply and remove modifiers that trigger on a key (e.g. onWake). */
function consume(r: Resident, key: 'onWake' | 'workBoost'): { promotion: number; boosted: boolean } {
  let promotion = 0;
  let boosted = false;
  r.modifiers = r.modifiers.filter((m) => {
    if (key === 'onWake' && m.onWake) {
      for (const [k, v] of Object.entries(m.onWake) as [StatPath, number][]) addStat(r, k, v);
      return false;
    }
    if (key === 'workBoost' && m.workBoost) {
      boosted = true;
      promotion = Math.max(promotion, m.promotionChance ?? 0);
      return false;
    }
    return true;
  });
  return { promotion, boosted };
}

const OPEN = Object.fromEntries(
  Object.entries(buildingData).map(([type, spec]) => [type, (spec as { open?: [number, number] }).open]),
) as Partial<Record<BuildingType, [number, number]>>;

export function isOpen(b: Building, hour: number): boolean {
  const open = OPEN[b.type];
  return !open || inHours(hour, open[0], open[1]);
}

/** Low need → high urgency. 100 → 0, 50 → ~0.46, 0 → 1.4. */
export function lack(v: number): number {
  return Math.pow((100 - v) / 100, 1.6) * 1.4;
}

function isMealTime(h: number): boolean {
  return inHours(h, 6.5, 8.5) || inHours(h, 11.5, 13.5) || inHours(h, 17.5, 20);
}

function home(r: Resident, type: ActionType, label: string, duration: number | null, cost = 0): Option {
  return { type, label, buildingId: r.homeBuildingId, roomId: r.homeRoomId, purposes: ['unit'], cost, duration };
}

function places(world: World, type: BuildingType, hour: number): Building[] {
  return Object.values(world.buildings).filter((b) => b.type === type && isOpen(b, hour));
}

/** Hour this resident gets up on a normal day. */
export function wakeHour(r: Resident): number {
  const job = jobOf(r.jobId);
  const base = job.workplace === null ? 8 : job.shift[0] - (job.workplace === 'home' ? 1 : 1.5);
  return Math.max(5.5, base - r.traits.diligence * 0.5);
}

export function inShift(r: Resident, hour: number): boolean {
  const job = jobOf(r.jobId);
  if (job.workplace === null || r.workplaceId === null) return false;
  return inHours(hour, job.shift[0] - 0.5, job.shift[1]);
}

export const ACTIONS: Record<ActionType, ActionDef> = {
  sleep: {
    icon: '💤',
    // Daytime naps only when really worn out.
    urgency: (r, h) =>
      lack(r.needs.energy) * (inHours(h, 7, 20) && r.needs.energy > 20 ? 0.45 : 1) +
      (inHours(h, 22, 5) ? 0.6 : 0) +
      (inHours(h, 23, 4) ? 0.5 : 0),
    weight: () => 1,
    perMinute: { energy: 0.17 },
    options: (_w, r) => [home(r, 'sleep', '睡覺', null)],
    done: (_w, r, h) =>
      (inHours(h, wakeHour(r), 21) && r.needs.energy >= 70) ||
      (!inHours(h, 21, wakeHour(r)) && r.needs.energy >= 100),
    finish: (_w, r) => {
      consume(r, 'onWake');
    },
  },

  eat: {
    icon: '🍜',
    urgency: (r, h) => lack(r.needs.hunger) + (isMealTime(h) && r.needs.hunger < 70 ? 0.75 : 0),
    weight: () => 1,
    perMinute: { hunger: 2.6 },
    options: (w, r, h) => [
      home(r, 'eat', '在家吃飯', 40, 8),
      ...places(w, 'restaurant', h).map((b) => ({
        type: 'eat' as const, label: '吃飯', buildingId: b.id, purposes: ['dining'], cost: 25, duration: 30,
      })),
    ],
  },

  work: {
    icon: '💼',
    // Work matters less over lunch, so people step out to eat.
    urgency: (r, h) => (!inShift(r, h) ? 0 : inHours(h, 12, 13.5) ? 0.3 : 0.85),
    weight: (r) => 1 + r.traits.diligence * 0.35,
    perMinute: { energy: -0.01, fun: -0.02 },
    options: (_w, r, h) => {
      if (!inShift(r, h)) return [];
      const job = jobOf(r.jobId);
      if (job.workplace === 'home') return [home(r, 'work', job.workLabel, null)];
      return [{ type: 'work', label: job.workLabel, buildingId: r.workplaceId!, purposes: job.rooms, cost: 0, duration: null }];
    },
    done: (_w, r, h) => !inShift(r, h),
    finish: (world, r, rng) => {
      const { boosted, promotion } = consume(r, 'workBoost');
      if (!boosted) return;
      if (rng.next() < promotion) {
        r.wageFactor = Math.round(r.wageFactor * 1.2 * 100) / 100;
        addStat(r, 'mood.hope', 20);
        addStat(r, 'mood.happiness', 15);
        logEvent(world, { type: 'promotion', drama: 6, actors: [r.id], where: r.location, text: `${r.name}靈光一閃，升職加薪了` });
      } else {
        addStat(r, 'mood.hope', 8);
      }
    },
  },

  socialize: {
    icon: '💬',
    urgency: (r, h) => lack(r.needs.social) + (inHours(h, 18, 22) ? 0.25 : 0),
    weight: (r) => 1 + r.traits.kindness * 0.25,
    perMinute: { social: 1.3, fun: 0.3 },
    options: (w, r, h) => [
      ...places(w, 'park', h).map((b) => ({
        type: 'socialize' as const, label: '在公園和人聊天', buildingId: b.id, purposes: ['outdoor'], cost: 0, duration: 60,
      })),
      ...places(w, 'restaurant', h).map((b) => ({
        type: 'socialize' as const, label: '和朋友聚餐', buildingId: b.id, purposes: ['dining'], cost: 20, duration: 75,
      })),
      ...joinFriends(w, r, h),
    ],
  },

  shop: {
    icon: '🛍',
    urgency: (r) => lack(r.needs.fun) * 0.8,
    weight: (r) => 1 + r.traits.desire * 0.4,
    perMinute: { fun: 1.1 },
    options: (w, _r, h) =>
      places(w, 'shop', h).map((b) => ({
        type: 'shop' as const, label: '逛街購物', buildingId: b.id, purposes: ['salesfloor'], cost: 30, duration: 30,
      })),
  },

  relax: {
    icon: '📺',
    urgency: (r) => lack(r.needs.fun) * 0.6 + 0.12,
    weight: () => 1,
    perMinute: { fun: 0.6 },
    options: (_w, r) => [home(r, 'relax', '在家休息', 60)],
  },

  steal: {
    icon: '🤫',
    // Rare on its own; desire, debt and a cold heart make it likelier. Demons push it with whispers.
    urgency: (r) => {
      const want = Math.pow(r.mood.desire / 100, 2) * 0.55;
      const broke = r.money < 300 ? 0.25 : 0;
      return Math.max(0, want + broke - 0.12);
    },
    weight: (r) => Math.max(0.1, 1 - r.traits.kindness * 0.6),
    perMinute: {},
    options: (w, _r, h) =>
      places(w, 'shop', h).map((b) => ({
        type: 'steal' as const, label: '順手牽羊', buildingId: b.id, purposes: ['salesfloor'], cost: 0, duration: 15,
      })),
    finish: (world, r, rng) => {
      const shop = world.buildings[r.action!.buildingId];
      const caught = rng.next() < 0.3;
      // Caught: too scared to try again for a couple of days. Got away: lies low for half a day.
      r.modifiers.push({ source: caught ? 'caught' : 'lying_low', actionBias: { steal: -3 }, expiresAt: world.time + (caught ? 2880 : 720) });
      if (caught) {
        r.money -= 150;
        addStat(r, 'mood.desire', -20);
        addStat(r, 'mood.stress', 25);
        addStat(r, 'mood.anxiety', 25);
        addStat(r, 'mood.happiness', -15);
        logEvent(world, { type: 'caught', drama: 7, actors: [r.id], where: r.location, text: `${r.name}在${shop.name}偷東西被當場抓到，罰款 $150` });
      } else {
        r.money += 60;
        addStat(r, 'mood.desire', -30);
        addStat(r, 'mood.anxiety', r.traits.kindness > -0.3 ? 15 : 3);
        logEvent(world, { type: 'theft', drama: 7, actors: [r.id], where: r.location, text: `${r.name}從${shop.name}順手牽羊，沒有人發現` });
      }
    },
  },

  stroll: {
    icon: '🌳',
    urgency: (r) => lack(r.needs.fun) * 0.7,
    weight: (r) => 1 + r.traits.courage * 0.2,
    perMinute: { fun: 0.9, social: 0.3 },
    options: (w, _r, h) =>
      places(w, 'park', h).map((b) => ({
        type: 'stroll' as const, label: '在公園散步', buildingId: b.id, purposes: ['outdoor'], cost: 0, duration: 45,
      })),
  },
};

/** Go where a partner or friend is already hanging out (dates happen this way). */
function joinFriends(world: World, r: Resident, hour: number): Option[] {
  const out: Option[] = [];
  for (const [id, tie] of Object.entries(r.ties)) {
    if (tie !== 'partner' && tie !== 'friend') continue;
    const other = world.residents[id];
    const a = other?.action;
    if (!a || a.startedAt < 0 || (a.type !== 'socialize' && a.type !== 'stroll')) continue;
    const b = world.buildings[a.buildingId];
    if (b.type === 'apartment' || !isOpen(b, hour)) continue;
    const date = tie === 'partner';
    out.push({
      type: 'socialize',
      label: date ? `和${other.name}約會` : `去找${other.name}`,
      buildingId: b.id,
      roomId: a.roomId,
      purposes: [],
      cost: a.cost,
      duration: 60,
      bonus: date ? 0.35 : 0.15,
    });
  }
  return out;
}

export function currentHour(world: World): number {
  return hourOf(world.time);
}
