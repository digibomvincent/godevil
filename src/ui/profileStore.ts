import { type Profile, migrateProfile, newProfile } from '../meta/achievements';

const KEY = 'godevil.profile';

/** The player's achievements and currency, kept in this browser. */
export function loadProfile(): Profile {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? migrateProfile(JSON.parse(raw)) : newProfile();
  } catch {
    return newProfile();
  }
}

export function saveProfile(p: Profile): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // Out of space: progress stays in memory for this session.
  }
}
