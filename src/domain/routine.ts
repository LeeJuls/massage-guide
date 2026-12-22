import type { Side } from './plan';
import type { Routine, Technique } from './schema';

/** One stretch of time in a routine: a move, on one side or on both at once. */
export interface Turn {
  technique: Technique;
  side: Side;
  /** Which move of the routine this is, from 1. */
  number: number;
  /** Seconds to get into place first. The other side of the same move needs less. */
  ready: number;
}

const READY = { move: 8, side: 5 } as const;

export function turnsOf(routine: Routine, techniques: ReadonlyMap<string, Technique>): Turn[] {
  return routine.moves.flatMap(({ techniqueId, sides }, i): Turn[] => {
    const technique = techniques.get(techniqueId);
    if (!technique) return [];
    const first = { technique, number: i + 1, ready: READY.move };
    return sides ? [{ ...first, side: 'L' }, { ...first, side: 'R', ready: READY.side }] : [{ ...first, side: 'C' }];
  });
}

export const secondsOf = (turns: readonly Turn[]): number => turns.reduce((sum, t) => sum + t.ready + t.technique.durationSec, 0);
