export const MINUTES_PER_DAY = 1440;

/** Day number, starting at 1. */
export function dayOf(time: number): number {
  return Math.floor(time / MINUTES_PER_DAY) + 1;
}

/** Hour of day as a float, 0 ≤ h < 24. */
export function hourOf(time: number): number {
  return (time % MINUTES_PER_DAY) / 60;
}

/** Whether hour h is in [start, end), wrapping past midnight when start > end. */
export function inHours(h: number, start: number, end: number): boolean {
  return start <= end ? h >= start && h < end : h >= start || h < end;
}

export function formatClock(time: number): string {
  const m = time % MINUTES_PER_DAY;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

// --- Calendar: 7-day weeks starting on Monday, 7-day seasons, 28-day years. ---

export const DAYS_PER_WEEK = 7;
export const DAYS_PER_SEASON = 7;
export const DAYS_PER_YEAR = DAYS_PER_SEASON * 4;

export const WEEKDAY_NAMES = ['週一', '週二', '週三', '週四', '週五', '週六', '週日'];

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
export const SEASON_NAMES: Record<Season, string> = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' };

/** 0 = Monday … 6 = Sunday. Day 1 is a Monday. */
export function weekdayOf(time: number): number {
  return (dayOf(time) - 1) % DAYS_PER_WEEK;
}

export function isWeekend(time: number): boolean {
  return weekdayOf(time) >= 5;
}

export function seasonOf(time: number): Season {
  return SEASONS[Math.floor((dayOf(time) - 1) / DAYS_PER_SEASON) % 4];
}

/** Year number, starting at 1. */
export function yearOf(time: number): number {
  return Math.floor((dayOf(time) - 1) / DAYS_PER_YEAR) + 1;
}

/** Sunrise and sunset hours per season. */
const DAYLIGHT: Record<Season, [number, number]> = {
  spring: [6, 18],
  summer: [5.2, 19.2],
  autumn: [6.2, 17.6],
  winter: [6.9, 16.9],
};

export function daylight(time: number): [number, number] {
  return DAYLIGHT[seasonOf(time)];
}

/**
 * The hour on an equinox day that looks like this moment: sunrise maps to 6:00 and
 * sunset to 18:00, so sky colours and darkness can be keyed to one table all year.
 */
export function solarHour(time: number): number {
  const h = hourOf(time);
  const [rise, set] = daylight(time);
  if (h >= rise && h < set) return 6 + ((h - rise) / (set - rise)) * 12;
  const night = 24 - (set - rise);
  const since = (h - set + 24) % 24;
  return (18 + (since / night) * 12) % 24;
}
