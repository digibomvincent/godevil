import type { ActionType, BuildingType, Moment } from '../sim/world';

export const JOB_COLOR: Record<string, string> = {
  office_worker: '#5b8def',
  clerk: '#f0b429',
  chef: '#e5533d',
  doctor: '#f4f4f4',
  police: '#2c3e91',
  freelancer: '#a66cc1',
  student: '#35c46a',
  unemployed: '#98a2a8',
};

export const BUILDING_COLOR: Record<BuildingType, string> = {
  apartment: '#d98e5b',
  office: '#6c8ebf',
  shop: '#e3c55a',
  restaurant: '#c8645a',
  hospital: '#f2f2f2',
  police: '#4a5a8a',
  park: '#6fae5f',
};

/** Icons for visible moments between people. */
export const MOMENT_ICON: Record<Moment['kind'], string> = { chat: '💬', friend: '😊', love: '❤️', fight: '💢', sad: '💔' };

export const ACTION_ICON: Record<ActionType, string> = {
  sleep: '💤',
  eat: '🍜',
  work: '💼',
  socialize: '💬',
  shop: '🛍',
  relax: '📺',
  stroll: '🌳',
  steal: '🤫',
};

/** 0 in daylight, up to ~0.62 at night, with dusk and dawn ramps. */
export function darkness(hour: number): number {
  const night = 0.62;
  if (hour >= 7 && hour < 17) return 0;
  if (hour >= 17 && hour < 20) return ((hour - 17) / 3) * night;
  if (hour >= 5 && hour < 7) return (1 - (hour - 5) / 2) * night;
  return night;
}

/** Stable small hash for per-object visual variation. */
export function hash(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    h = Math.imul(h ^ 0x9e3779b9, 16777619);
  }
  return h >>> 0;
}
