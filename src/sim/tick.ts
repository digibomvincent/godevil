import { Rng } from './rng';
import { decide } from './systems/decide';
import { advance } from './systems/move';
import { dailyEconomy, updateNeeds } from './systems/needs';
import { regenPower } from './systems/power';
import { hourlyIncidents } from './systems/incidents';
import { dailyLife } from './systems/life';
import { fadeRelations, updateSocial } from './systems/social';
import { MINUTES_PER_DAY } from './time';
import type { World } from './world';

/** Advance the world by one game minute. Deterministic for a given world state. */
export function step(world: World): void {
  const rng = new Rng(world.rngState);
  for (const r of Object.values(world.residents)) {
    updateNeeds(world, r);
    advance(world, r);
    decide(world, r, rng);
  }
  updateSocial(world, rng);
  regenPower(world);
  world.time += 1;
  if (world.time % 60 === 0) hourlyIncidents(world, rng);
  if (world.apparitions.length > 0 && world.apparitions[0].until <= world.time) {
    world.apparitions = world.apparitions.filter((a) => a.until > world.time);
  }
  if (world.time % MINUTES_PER_DAY === 0) {
    dailyEconomy(world);
    fadeRelations(world);
    dailyLife(world, rng);
  }
  world.rngState = rng.getState();
}

export function run(world: World, minutes: number): void {
  for (let i = 0; i < minutes; i++) step(world);
}
