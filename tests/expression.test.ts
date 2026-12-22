import { describe, expect, it } from 'vitest';
import { expressionOf } from '../src/render3d/expression';
import { generateWorld } from '../src/sim/cityGen';

describe('expressionOf', () => {
  const base = () => {
    const w = generateWorld(7);
    const r = Object.values(w.residents)[0];
    r.health = 100;
    r.needs.energy = 80;
    r.mood = { happiness: 50, stress: 10, hope: 50, anxiety: 10, desire: 10 };
    r.moment = null;
    r.action = null;
    return { w, r };
  };
  it('follows mood', () => {
    const { w, r } = base();
    expect(expressionOf(r, w.time)).toBe('neutral');
    r.mood.happiness = 90;
    expect(expressionOf(r, w.time)).toBe('happy');
    r.mood.happiness = 10;
    expect(expressionOf(r, w.time)).toBe('sad');
    r.mood.stress = 90;
    expect(expressionOf(r, w.time)).toBe('worried');
  });
  it('a moment beats mood, and only while it lasts', () => {
    const { w, r } = base();
    r.moment = { kind: 'fight', withId: null, until: w.time + 5 };
    expect(expressionOf(r, w.time)).toBe('angry');
    r.moment.kind = 'love';
    expect(expressionOf(r, w.time)).toBe('love');
    expect(expressionOf(r, w.time + 10)).toBe('neutral');
  });
  it('sleep, illness and exhaustion show', () => {
    const { w, r } = base();
    r.needs.energy = 5;
    expect(expressionOf(r, w.time)).toBe('tired');
    r.health = 20;
    expect(expressionOf(r, w.time)).toBe('sick');
  });
});
