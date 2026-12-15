import { describe, expect, it } from 'vitest';
import { generateWorld } from '../src/sim/cityGen';
import { castBlocker, castSpell, chooseSide } from '../src/sim/commands';
import { SPELLS, spellsFor } from '../src/sim/spells';
import { powerRate } from '../src/sim/systems/power';
import { run, step } from '../src/sim/tick';
import type { World } from '../src/sim/world';

function world(side: 'god' | 'demon', seed = 42): World {
  const w = generateWorld(seed, side);
  w.player.power = 100;
  return w;
}

const ids = (w: World) => Object.keys(w.residents);

describe('spell data', () => {
  it('has the ten first-version spells, five per side', () => {
    expect(SPELLS).toHaveLength(10);
    expect(spellsFor('god')).toHaveLength(5);
    expect(spellsFor('demon')).toHaveLength(5);
    for (const s of SPELLS) {
      expect(s.cost).toBeGreaterThan(0);
      expect(s.cooldown).toBeGreaterThan(0);
    }
  });
});

describe('casting', () => {
  it('spends points, starts cooldowns and refuses when it cannot', () => {
    const w = world('god');
    const [a, b] = ids(w);
    expect(castSpell(w, 'good_dream', [a]).ok).toBe(true);
    expect(w.player.power).toBe(95);
    expect(castBlocker(w, 'good_dream')).toMatch(/冷卻/);
    expect(castBlocker(w, 'just_in_time', [a])).toMatch(/剛被施過法/);
    expect(castBlocker(w, 'whisper')).toMatch(/陣營/);
    expect(castBlocker(w, 'encounter', [b, b])).toMatch(/不同/);
    w.player.power = 3;
    expect(castBlocker(w, 'just_in_time', [b])).toMatch(/點數不足/);
    expect(castSpell(w, 'just_in_time', [b]).ok).toBe(false);
  });

  it('cooldowns expire with game time', () => {
    const w = world('god');
    castSpell(w, 'good_dream', [ids(w)[0]]);
    run(w, 31);
    expect(castBlocker(w, 'good_dream')).toBeNull();
  });

  it('good dream lifts the mood when the resident wakes up', () => {
    const w = world('god');
    run(w, 15 * 60); // to 21:00
    const r = Object.values(w.residents)[0];
    castSpell(w, 'good_dream', [r.id]);
    expect(r.modifiers.some((m) => m.onWake)).toBe(true);
    let woke = false;
    for (let i = 0; i < 1440 && !woke; i++) {
      step(w);
      woke = !r.modifiers.some((m) => m.onWake);
    }
    expect(woke).toBe(true);
  });

  it('encounter sends both residents to the same room', () => {
    const w = world('god');
    run(w, 60 * 12); // 18:00
    const [a, b] = Object.values(w.residents);
    const before = a.relations[b.id] ?? 0;
    castSpell(w, 'encounter', [a.id, b.id]);
    expect(a.action!.roomId).toBe(b.action!.roomId);
    expect(a.relations[b.id]).toBe(Math.min(100, before + 15));
    let met = false;
    for (let i = 0; i < 180 && !met; i++) {
      step(w);
      met = a.location.kind === 'building' && b.location.kind === 'building' && a.location.roomId === b.location.roomId;
    }
    expect(met).toBe(true);
  });

  it('whisper makes theft far more likely', () => {
    let thefts = 0;
    for (const seed of [1, 2, 3, 4]) {
      const w = world('demon', seed);
      run(w, 120);
      for (const id of ids(w).slice(0, 8)) {
        w.player.cooldowns = {};
        castSpell(w, 'whisper', [id]);
      }
      run(w, 720);
      thefts += w.events.filter((e) => e.type === 'theft' || e.type === 'caught').length;
    }
    expect(thefts).toBeGreaterThan(4);
  });

  it('black monday raises anxiety across the city and logs an event', () => {
    const w = world('demon');
    const before = Object.values(w.residents).reduce((s, r) => s + r.mood.anxiety, 0);
    expect(castSpell(w, 'black_monday', []).ok).toBe(true);
    const after = Object.values(w.residents).reduce((s, r) => s + r.mood.anxiety, 0);
    expect(after).toBeGreaterThan(before + 50 * 15);
    expect(w.events.some((e) => e.type === 'spell:black_monday')).toBe(true);
  });

  it('every spell can be cast on its side without errors', () => {
    for (const side of ['god', 'demon'] as const) {
      const w = world(side);
      run(w, 60 * 6);
      const [a, b] = ids(w);
      for (const s of spellsFor(side)) {
        w.player.power = 100;
        w.player.cooldowns = {};
        const targets = s.target === 'one' ? [a] : s.target === 'two' ? [a, b] : [];
        expect(castSpell(w, s.id, targets).ok, s.id).toBe(true);
        run(w, 5);
      }
      run(w, 1440);
    }
  });

  it('spells keep the world deterministic and serializable', () => {
    const play = () => {
      const w = world('demon', 8);
      run(w, 300);
      castSpell(w, 'discord', ids(w).slice(0, 2));
      run(w, 300);
      castSpell(w, 'bad_luck', [ids(w)[3]]);
      run(w, 300);
      return w;
    };
    const a = play();
    const b = play();
    expect(a).toEqual(b);
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
  });
});

describe('power', () => {
  it.each(['god', 'demon'] as const)('%s regenerates slowly and never passes 100', (side) => {
    const w = generateWorld(42, side);
    chooseSide(w, side);
    w.player.power = 0;
    run(w, 1440);
    expect(w.player.power).toBeGreaterThan(3);
    expect(w.player.power).toBeLessThan(60);
    w.player.power = 99.9;
    run(w, 600);
    expect(w.player.power).toBeLessThanOrEqual(100);
  });

  it('god gains more after a miracle; demon gains more after black monday', () => {
    for (const [side, spell] of [['god', 'miracle'], ['demon', 'black_monday']] as const) {
      const w = world(side);
      run(w, 120);
      const before = powerRate(w);
      castSpell(w, spell, []);
      expect(powerRate(w)).toBeGreaterThan(before * 2);
    }
  });
});
