import { describe, expect, it } from 'vitest';
import { generateWorld } from '../src/sim/cityGen';
import { castSpell, chooseSide } from '../src/sim/commands';
import { DRAMA_CHRONICLE, DRAMA_RECORD, chronicle, logEvent } from '../src/sim/events';
import { Rng } from '../src/sim/rng';
import { interact, partnerOf, quarrel, setTie } from '../src/sim/systems/social';
import { run } from '../src/sim/tick';
import type { Resident, World } from '../src/sim/world';

function pairCount(world: World, tie: string): number {
  let n = 0;
  for (const r of Object.values(world.residents)) for (const t of Object.values(r.ties)) if (t === tie) n++;
  return n / 2;
}

/** Two unrelated adults of a similar age, neither with a partner. */
function strangers(world: World): [Resident, Resident] {
  const free = Object.values(world.residents).filter((r) => r.age >= 22 && r.age < 60 && !partnerOf(r));
  for (const a of free) {
    for (const b of free) {
      if (a !== b && !a.ties[b.id] && Math.abs(a.age - b.age) <= 8) return [a, b];
    }
  }
  throw new Error('no strangers');
}

describe('relationships', () => {
  it('starts households as family or couples, symmetrically', () => {
    const w = generateWorld(42);
    expect(pairCount(w, 'family') + pairCount(w, 'spouse')).toBeGreaterThan(10);
    expect(pairCount(w, 'spouse')).toBeGreaterThan(0);
    for (const r of Object.values(w.residents)) {
      for (const [id, tie] of Object.entries(r.ties)) {
        expect(w.residents[id].ties[r.id]).toBe(tie);
        expect(w.residents[id].homeRoomId).toBe(r.homeRoomId);
      }
      expect(Object.values(r.ties).filter((t) => t === 'partner' || t === 'spouse').length).toBeLessThanOrEqual(1);
    }
  });

  it('grows friendships and new couples over a few days, keeping ties symmetric', () => {
    let couples = 0;
    let friends = 0;
    for (const seed of [1, 7, 42]) {
      const w = generateWorld(seed);
      run(w, 5 * 1440);
      couples += w.events.filter((e) => e.type === 'couple').length;
      friends += pairCount(w, 'friend');
      for (const r of Object.values(w.residents)) {
        expect(Object.values(r.ties).filter((t) => t === 'partner' || t === 'spouse').length).toBeLessThanOrEqual(1);
        for (const [id, tie] of Object.entries(r.ties)) expect(w.residents[id].ties[r.id]).toBe(tie);
        for (const v of Object.values(r.relations)) expect(Math.abs(v)).toBeLessThanOrEqual(100);
      }
      // People meet beyond their own household.
      const met = Object.values(w.residents).reduce((s, r) => s + Object.keys(r.relations).length, 0) / 50;
      expect(met).toBeGreaterThan(10);
    }
    expect(friends).toBeGreaterThan(10);
    expect(couples).toBeGreaterThanOrEqual(1);
  }, 30_000);

  it('turns repeated good talks into friendship, and bad blood into enmity', () => {
    const w = generateWorld(3);
    const [a, b] = strangers(w);
    a.traits.kindness = b.traits.kindness = 1;
    a.mood.stress = b.mood.stress = 0;
    const rng = new Rng(9);
    for (let i = 0; i < 40 && a.ties[b.id] !== 'friend'; i++) interact(w, a, b, rng);
    expect(a.ties[b.id]).toBe('friend');
    expect(w.events.some((e) => e.type === 'friends' && e.actors.includes(a.id) && e.actors.includes(b.id))).toBe(true);

    const [c, d] = strangers(w);
    for (let i = 0; i < 10 && c.ties[d.id] !== 'enemy'; i++) quarrel(w, c, d, rng);
    expect(c.ties[d.id]).toBe('enemy');
    expect(d.ties[c.id]).toBe('enemy');
  });

  it('breaks couples up when they fall out', () => {
    const w = generateWorld(3);
    const [a, b] = strangers(w);
    setTie(a, b, 'partner');
    a.relations[b.id] = b.relations[a.id] = 30;
    const rng = new Rng(5);
    for (let i = 0; i < 5 && a.ties[b.id] === 'partner'; i++) quarrel(w, a, b, rng);
    expect(a.ties[b.id]).toBe('ex');
    expect(w.events.some((e) => e.type === 'breakup')).toBe(true);
  });

  it('lets a partner lift hope and enemies feed anxiety', () => {
    const base = generateWorld(11);
    const [a, b] = strangers(base);
    const c = b;
    const loved = JSON.parse(JSON.stringify(base)) as World;
    setTie(loved.residents[a.id], loved.residents[b.id], 'partner');
    const hated = JSON.parse(JSON.stringify(base)) as World;
    for (const other of Object.values(hated.residents).filter((r) => r.id !== c.id && !c.ties[r.id]).slice(0, 3)) {
      setTie(hated.residents[c.id], other, 'enemy');
    }
    run(base, 1440);
    run(loved, 1440);
    run(hated, 1440);
    expect(loved.residents[a.id].mood.hope).toBeGreaterThan(base.residents[a.id].mood.hope);
    expect(hated.residents[c.id].mood.anxiety).toBeGreaterThan(base.residents[c.id].mood.anxiety);
  });
});

describe('events and drama', () => {
  it('keeps only drama 4+ and files events in each actor\'s life record', () => {
    const w = generateWorld(1);
    run(w, 3 * 1440);
    expect(w.events.length).toBeGreaterThan(5);
    for (const e of w.events) {
      expect(e.drama).toBeGreaterThanOrEqual(DRAMA_RECORD);
      for (const id of e.actors) expect(w.residents[id].history).toContain(e.id);
    }
    expect(logEvent(w, { type: 'chat', drama: 2, actors: [], where: null, text: '閒聊' })).toBeNull();
  });

  it('lists the chronicle newest first, high drama only', () => {
    const w = generateWorld(1);
    run(w, 4 * 1440);
    const list = chronicle(w);
    for (const e of list) expect(e.drama).toBeGreaterThanOrEqual(DRAMA_CHRONICLE);
    for (let i = 1; i < list.length; i++) expect(list[i - 1].time).toBeGreaterThanOrEqual(list[i].time);
    expect(chronicle(w, DRAMA_RECORD).length).toBe(w.events.length);
  });

  it('discord records a quarrel and leaves both quick to anger', () => {
    const w = generateWorld(42);
    run(w, 4 * 60); // 10:00: coworkers at their desks
    chooseSide(w, 'demon');
    w.player.power = 100;
    const byRoom = new Map<string, Resident[]>();
    for (const r of Object.values(w.residents)) {
      if (r.location.kind === 'building' && r.action?.startedAt !== -1) {
        const list = byRoom.get(r.location.roomId) ?? [];
        list.push(r);
        byRoom.set(r.location.roomId, list);
      }
    }
    const [a, b] = [...byRoom.values()].find((l) => l.length >= 2)!;
    const res = castSpell(w, 'discord', [a.id, b.id]);
    expect(res.ok).toBe(true);
    const e = w.events.at(-1)!;
    expect(e.actors).toEqual([a.id, b.id]);
    expect(e.drama).toBeGreaterThanOrEqual(5);
    expect(a.modifiers.some((m) => (m.quarrel ?? 0) > 0)).toBe(true);
  });

  it('does not let anyone go on a shoplifting spree', () => {
    for (const seed of [1, 7, 42]) {
      const w = generateWorld(seed);
      run(w, 5 * 1440);
      const last = new Map<string, number>();
      for (const e of w.events) {
        if (e.type !== 'theft' && e.type !== 'caught') continue;
        const prev = last.get(e.actors[0]);
        if (prev !== undefined) expect(e.time - prev).toBeGreaterThanOrEqual(720);
        last.set(e.actors[0], e.time);
      }
    }
  });

  it('stays deterministic and serializable with relationships', () => {
    const a = generateWorld(8);
    const b = generateWorld(8);
    run(a, 2 * 1440);
    run(b, 2 * 1440);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const copy = JSON.parse(JSON.stringify(a)) as World;
    run(a, 300);
    run(copy, 300);
    expect(JSON.stringify(copy)).toBe(JSON.stringify(a));
  });
});
