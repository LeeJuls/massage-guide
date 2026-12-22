import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Showing } from '../domain/schema';

export interface DemoState {
  demo: Showing | null;
  /** The movement shown now. */
  index: number;
  playing: boolean;
  /** The person chose this movement: it repeats. Otherwise the next one follows by itself. */
  held: boolean;
  choose: (index: number) => void;
  /** The body went on to this movement by itself. */
  follow: (index: number) => void;
  toggle: () => void;
}

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** What is being demonstrated on the body. Shared by the body, which plays it, and the method, which names the step. */
export function useDemo(demo: Showing | null, key: string, paused = false): DemoState {
  const fresh = () => ({ key, index: 0, playing: !still(), held: false });
  const [kept, setState] = useState(fresh);
  // Another method starts from its first movement, in the same render.
  const state = kept.key === key ? kept : fresh();
  useEffect(() => { setState((s) => (s.key === key ? s : { key, index: 0, playing: !still(), held: false })); }, [key]);
  const choose = useCallback((index: number) => setState((s) => ({ ...s, index, held: true, playing: true })), []);
  const follow = useCallback((index: number) => setState((s) => ({ ...s, index })), []);
  const toggle = useCallback(() => setState((s) => ({ ...s, playing: !s.playing })), []);
  const { index, held } = state;
  const playing = state.playing && !paused;
  return useMemo(() => ({ demo, index, playing, held, choose, follow, toggle }), [demo, index, playing, held, choose, follow, toggle]);
}
