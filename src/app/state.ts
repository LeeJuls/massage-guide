import type { Side } from '../domain/plan';
import type { Guide, PainType } from '../domain/schema';

export interface Pick {
  regionId: string;
  side: Side;
  /** What was touched or searched for. Absent when the whole area was chosen from the list. */
  part?: { kind: 'muscle' | 'bone'; id: string };
  /** Where the body was touched, in model space. */
  point?: readonly [number, number, number];
  /** From where it was looked at then. The body keeps showing that face. */
  look?: readonly [number, number, number];
}

/** Everything the person has told us. It lives in memory only and is never stored or sent. */
export interface State {
  pick: Pick | null;
  pain: PainType | null;
  /**
   * The warning signs of this area. `open`: not answered yet. `clear`: "none of these". `stop`: one was chosen.
   * They do not depend on the kind of pain, so an answer of "none" outlives a change of pain, and nothing else.
   */
  safety: 'open' | 'clear' | 'stop';
  redFlagId: string | null;
  /** Muscle whose method is open. */
  muscleId: string | null;
  /** The standing stretches: their overview, the turn that runs now, or the end. They ask nothing about pain. */
  routine: { at: 'list' | 'done' | number; paused: boolean } | null;
}

export type Action =
  | { type: 'pick'; pick: Pick }
  | { type: 'side'; side: Side }
  | { type: 'pain'; pain: PainType }
  | { type: 'clear' }
  | { type: 'stop'; redFlagId: string }
  | { type: 'undoStop' }
  | { type: 'open'; muscleId: string }
  | { type: 'close' }
  | { type: 'changePain' }
  | { type: 'routine'; at: 'list' | 'done' | number }
  | { type: 'pause'; paused: boolean }
  | { type: 'restart' };

export const initial: State = { pick: null, pain: null, safety: 'open', redFlagId: null, muscleId: null, routine: null };

export function reduce(s: State, a: Action): State {
  switch (a.type) {
    case 'pick': return { ...initial, pick: a.pick };
    // Another side is another body part: the warning signs are asked again.
    case 'side': return s.pick ? { ...s, pick: withSide(s.pick, a.side), safety: 'open', redFlagId: null } : s;
    case 'pain': return { ...s, pain: a.pain, safety: kept(s), redFlagId: null, muscleId: null };
    case 'clear': return { ...s, safety: 'clear', redFlagId: null };
    case 'stop': return { ...s, safety: 'stop', redFlagId: a.redFlagId, muscleId: null };
    case 'undoStop': return { ...s, safety: 'open', redFlagId: null };
    case 'open': return { ...s, muscleId: a.muscleId };
    case 'close': return { ...s, muscleId: null };
    case 'changePain': return { ...s, pain: null, safety: kept(s), redFlagId: null, muscleId: null };
    case 'routine': return { ...initial, routine: { at: a.at, paused: false } };
    case 'pause': return s.routine ? { ...s, routine: { ...s.routine, paused: a.paused } } : s;
    case 'restart': return initial;
  }
}

const kept = (s: State): State['safety'] => (s.safety === 'clear' ? 'clear' : 'open');

function withSide(pick: Pick, side: Side): Pick {
  if (side === pick.side) return pick;
  // The touched point belongs to the old side. The face does not: the back of one hand becomes the back of the other.
  const { point: _, look, ...rest } = pick;
  const swap = (pick.side === 'L' && side === 'R') || (pick.side === 'R' && side === 'L');
  return { ...rest, side, ...(look && { look: swap ? ([-look[0], look[1], look[2]] as const) : look }) };
}

export type Screen = 'pick' | 'pain' | 'missing' | 'safety' | 'stop' | 'plan' | 'method' | 'routine' | 'turn' | 'finish';

/** The one screen that fits the answers so far. No kind of pain in any area reaches guidance past an unanswered or failed check. */
export function screenOf(s: State, guide: Guide | undefined): Screen {
  if (s.routine) return s.routine.at === 'list' ? 'routine' : s.routine.at === 'done' ? 'finish' : 'turn';
  if (!s.pick) return 'pick';
  if (!s.pain) return 'pain';
  if (!guide) return 'missing';
  if (s.safety === 'stop') return 'stop';
  if (s.safety !== 'clear') return 'safety';
  return s.muscleId ? 'method' : 'plan';
}
