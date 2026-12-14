import { jobOf } from '../sim/jobs';
import type { Resident, World } from '../sim/world';

/** One-line description of what a resident is doing right now. */
export function describeActivity(world: World, r: Resident): string {
  const a = r.action;
  if (!a) return '發呆';
  const target = world.buildings[a.buildingId];
  const where = a.buildingId === r.homeBuildingId ? '家' : target.name;
  if (a.startedAt < 0) {
    const step = a.steps[0];
    if (step.kind === 'stairs') return `換樓層到 ${step.toFloor}F（要去${a.label}）`;
    return `前往${where}，準備${a.label}`;
  }
  const floor = a.floor > 1 ? ` ${a.floor}F` : '';
  return a.buildingId === r.homeBuildingId ? `在家${a.label.replace(/^在家/, '')}` : `${a.label} · ${target.name}${floor}`;
}

export function describeJob(world: World, r: Resident): string {
  const job = jobOf(r.jobId);
  if (!r.workplaceId || r.workplaceId === r.homeBuildingId) return job.name;
  return `${job.name} @ ${world.buildings[r.workplaceId].name}`;
}
