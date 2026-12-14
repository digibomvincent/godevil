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
