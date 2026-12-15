import jobData from '../data/jobs.json';
import type { BuildingType } from './world';

export interface Job {
  id: string;
  name: string;
  /** Building type worked at; 'home' works from the resident's unit; null has no work. */
  workplace: BuildingType | 'home' | null;
  rooms: string[];
  /** [start, end) in hours. */
  shift: [number, number];
  /** Paid over a full shift. */
  wage: number;
  /** Paid every midnight (allowance, benefits). */
  daily: number;
  /** Relative share among working-age adults. */
  weight: number;
  workLabel: string;
  /** 'weekdays' jobs have Saturdays and Sundays off. */
  days?: 'weekdays' | 'all';
}

export const JOBS: Record<string, Job> = Object.fromEntries(
  Object.entries(jobData).map(([id, j]) => [id, { id, ...(j as Omit<Job, 'id'>) }]),
);

export function jobOf(jobId: string): Job {
  const job = JOBS[jobId];
  if (!job) throw new Error(`Unknown job ${jobId}`);
  return job;
}

export function shiftMinutes(job: Job): number {
  const [s, e] = job.shift;
  return ((e - s + 24) % 24) * 60;
}
