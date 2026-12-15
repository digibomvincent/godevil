import { describe, expect, it } from 'vitest';
import { generateWorld } from '../src/sim/cityGen';
import { logEvent } from '../src/sim/events';
import { run } from '../src/sim/tick';
import { Director, EVENT_HOLD_MS, IDLE_RESUME_MS, RESIDENT_HOLD_MS, pickResident } from '../src/ui/director';

const fixed = () => 0;

describe('director', () => {
  it('does nothing while off', () => {
    const w = generateWorld(1);
    const d = new Director(fixed);
    expect(d.update(w, 0)).toBeNull();
  });

  it('flies to a fresh high-drama event, holds it, then moves on', () => {
    const w = generateWorld(1);
    run(w, 600);
    const d = new Director(fixed);
    d.setEnabled(true);
    const [a] = Object.keys(w.residents);
    const e = logEvent(w, { type: 'test', drama: 8, actors: [a], where: null, text: '大事發生' })!;
    const f = d.update(w, 1000);
    expect(f).toEqual({ kind: 'event', event: e });
    expect(d.update(w, 1000 + EVENT_HOLD_MS - 1)).toBeNull();
    // A newer event waits until the current one has had its time.
    const e2 = logEvent(w, { type: 'test', drama: 7, actors: [a], where: null, text: '又一件' })!;
    expect(d.update(w, 1000 + EVENT_HOLD_MS - 1)).toBeNull();
    expect(d.update(w, 1000 + EVENT_HOLD_MS)).toEqual({ kind: 'event', event: e2 });
    // Nothing new: falls back to following a resident.
    const next = d.update(w, 1000 + 2 * EVENT_HOLD_MS);
    expect(next?.kind).toBe('resident');
    expect(d.update(w, 1000 + 2 * EVENT_HOLD_MS + RESIDENT_HOLD_MS - 1)).toBeNull();
  });

  it('ignores mid-drama and stale events', () => {
    const w = generateWorld(1);
    run(w, 600);
    const d = new Director(fixed);
    d.setEnabled(true);
    const [a] = Object.keys(w.residents);
    logEvent(w, { type: 'test', drama: 5, actors: [a], where: null, text: '小事' });
    expect(d.update(w, 0)?.kind).toBe('resident');
    const old = generateWorld(2);
    logEvent(old, { type: 'test', drama: 9, actors: [], where: null, text: '很久以前' });
    run(old, 7 * 60);
    const d2 = new Director(fixed);
    d2.setEnabled(true);
    expect(d2.update(old, 0)?.kind).toBe('resident');
  });

  it('pauses on player input and resumes after idling', () => {
    const w = generateWorld(1);
    const d = new Director(fixed);
    d.setEnabled(true);
    d.interrupt(5000);
    expect(d.pausedFor(5000)).toBe(IDLE_RESUME_MS);
    logEvent(w, { type: 'test', drama: 9, actors: [], where: null, text: '神蹟' });
    expect(d.update(w, 5000 + IDLE_RESUME_MS - 1)).toBeNull();
    expect(d.update(w, 5000 + IDLE_RESUME_MS)?.kind).toBe('event');
  });

  it('prefers residents whose lives have been eventful', () => {
    const w = generateWorld(1);
    run(w, 600);
    const ids = Object.keys(w.residents);
    logEvent(w, { type: 'test', drama: 6, actors: [ids[5]], where: null, text: '升職了' });
    expect(pickResident(w, null, fixed)).toEqual({ id: ids[5], reason: '升職了' });
    // Excluding the current one rotates to someone else.
    expect(pickResident(w, ids[5], fixed)?.id).not.toBe(ids[5]);
  });
});
