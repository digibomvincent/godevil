/** Which face a resident pulls right now (no three.js here, so it can be tested). */
import type { Resident } from '../sim/world';

export type Expression = 'neutral' | 'happy' | 'joy' | 'love' | 'sad' | 'angry' | 'worried' | 'tired' | 'sick' | 'sleep';

export const EXPRESSIONS: Expression[] = ['neutral', 'happy', 'joy', 'love', 'sad', 'angry', 'worried', 'tired', 'sick', 'sleep'];

/** A moment with someone shows first, then how they are, then how they feel. */
export function expressionOf(r: Resident, time: number): Expression {
  if (r.action?.type === 'sleep' && r.action.startedAt >= 0) return 'sleep';
  const m = r.moment && r.moment.until > time ? r.moment.kind : null;
  if (m === 'love') return 'love';
  if (m === 'friend') return 'joy';
  if (m === 'fight') return 'angry';
  if (m === 'sad') return 'sad';
  if (r.health < 40) return 'sick';
  if (r.needs.energy < 15) return 'tired';
  if (r.mood.stress > 75 || r.mood.anxiety > 75) return 'worried';
  if (r.mood.happiness >= 70) return 'happy';
  if (r.mood.happiness <= 25) return 'sad';
  return 'neutral';
}
