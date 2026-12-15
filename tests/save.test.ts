import { describe, expect, it } from 'vitest';
import { generateWorld } from '../src/sim/cityGen';
import { castSpell, chooseSide } from '../src/sim/commands';
import { SAVE_VERSION, deserialize, serialize, summarize } from '../src/sim/save';
import { startIncident } from '../src/sim/systems/incidents';
import { Rng } from '../src/sim/rng';
import { run } from '../src/sim/tick';

describe('save and load', () => {
  it('restores a city exactly, and it carries on as if never saved', () => {
    const w = generateWorld(42);
    chooseSide(w, 'demon');
    run(w, 2 * 1440 + 300);
    startIncident(w, new Rng(1), 'blackout', Object.keys(w.buildings)[3]);
    const text = serialize(w, 1234);
    const { world: loaded, savedAt } = deserialize(text);
    expect(savedAt).toBe(1234);
    expect(loaded).toEqual(w);
    run(w, 600);
    run(loaded, 600);
    expect(loaded).toEqual(w);
  });

  it('summarises a save for the slot list', () => {
    const w = generateWorld(7);
    chooseSide(w, 'god');
    run(w, 90);
    const s = summarize(w, 99);
    expect(s).toMatchObject({ savedAt: 99, time: w.time, side: 'god', seed: 7 });
    expect(s.population).toBe(Object.keys(w.residents).length);
  });

  it('upgrades a bare world from an older build', () => {
    const w = generateWorld(1);
    chooseSide(w, 'god');
    run(w, 120);
    const old = JSON.parse(JSON.stringify(w));
    delete old.incidents;
    delete old.nextId;
    for (const r of Object.values(old.residents) as Record<string, unknown>[]) {
      delete r.health;
      delete r.misery;
      delete r.ties;
      delete r.moment;
    }
    const { world } = deserialize(JSON.stringify(old));
    expect(world.incidents).toEqual([]);
    expect(world.nextId).toBeGreaterThanOrEqual(Object.keys(world.residents).length);
    for (const r of Object.values(world.residents)) {
      expect(r.health).toBe(100);
      expect(r.ties).toEqual({});
      expect(w.residents[`r${world.nextId}`]).toBeUndefined();
    }
    run(world, 2 * 1440);
    expect(castSpell(world, 'good_dream', [Object.keys(world.residents)[0]]).ok).toBe(true);
  });

  it('refuses files that are not saves, or from a newer version', () => {
    expect(() => deserialize('not json')).toThrow(/JSON/);
    expect(() => deserialize('{"hello":1}')).toThrow();
    const w = generateWorld(1);
    const future = JSON.parse(serialize(w, 0));
    future.version = SAVE_VERSION + 1;
    expect(() => deserialize(JSON.stringify(future))).toThrow(/較新/);
  });
});
