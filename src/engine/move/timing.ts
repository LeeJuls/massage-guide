/** The part of a clip that says how long things take. */
export interface Timed { path: readonly unknown[]; pace?: number | undefined; hold?: number | undefined }

const PACE = 2.2, HOLD = 2, REST = 0.7;
const ease = (k: number) => { const v = Math.min(1, Math.max(0, k)); return v * v * v * (v * (6 * v - 15) + 10); };

/** Seconds for one round: through every posture, with a stay in each, and back to the start. */
export const roundOf = ({ path, pace = PACE, hold = HOLD }: Timed): number => path.length * (pace + hold) + pace + REST;
/** How long a movement is shown before the next one follows, in whole rounds. */
export const shownFor = (clip: Timed): number => roundOf(clip) * Math.max(1, Math.round(9 / roundOf(clip)));

/** Between which two stops the body is at `t` seconds. Stop 0 is the start. */
export function howFar({ path, pace = PACE, hold = HOLD }: Timed, t: number): { from: number; to: number; k: number } {
  const leg = pace + hold, i = Math.floor(t / leg);
  if (i < path.length) return { from: i, to: i + 1, k: ease((t - i * leg) / pace) };
  return { from: path.length, to: 0, k: ease((t - path.length * leg) / pace) };
}
