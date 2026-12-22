import type { Clip } from '../../domain/schema.ts';

/** One moment of a movement, free of any place on the body. */
export interface Moment {
  /** Place on the path, 0 to 1. */
  along: number;
  /** Small shift on the skin, in metres: along the path and across it. */
  shift: readonly [number, number];
  /** Height over the skin, in metres. */
  lift: number;
  /** How far the touch sinks in: 0 to 1. Negative when the muscle is lifted. */
  press: number;
  /** How far the hand is closed: 0 to 1. */
  close: number;
}

type Move = Clip['move'];
const TAU = Math.PI * 2;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** Eases from 0 to 1 while `t` runs from `a` to `b`. */
const ease = (t: number, a: number, b: number) => { const k = clamp((t - a) / (b - a)); return k * k * (3 - 2 * k); };
/** There and back again, 0 to 1 to 0, at an even pace with soft turns. */
const sway = (t: number) => (1 - Math.cos(t * TAU)) / 2;

/** Seconds for one round. Slow on purpose: the person copies this pace. */
export const ROUND: Record<Move, number> = { stroke: 3.4, glide: 4.4, circle: 2.4, knead: 2.8, press: 6, tap: 0.6, lean: 6.5, roll: 5, rest: 6 };
/** Rounds from one end of the path to the other, for movements that work spot by spot. */
const SPOTS = 3;
/** How long a movement is shown before the next one follows, in whole rounds. */
export const showFor = (move: Move): number => ROUND[move] * Math.max(1, Math.round(7 / ROUND[move]));

const CIRCLE = 0.011;

/** The movement at `t` seconds. `t = 0` always touches the skin, so a still picture shows where the hand belongs. */
export function moment(move: Move, t: number): Moment {
  const round = Math.floor(t / ROUND[move]);
  const k = t / ROUND[move] - round;
  // Spot by spot along the path and back again, moving on while the touch is lifted.
  const spot = (n: number) => { const i = n % (2 * SPOTS - 2); return (i < SPOTS ? i : 2 * SPOTS - 2 - i) / (SPOTS - 1); };
  const still: Moment = { along: 0.5, shift: [0, 0], lift: 0, press: 0.4, close: 0 };
  switch (move) {
    case 'stroke':
    case 'glide': {
      const back = ease(k, 0.78, 0.97);
      return { along: ease(k, 0.03, 0.72) - back, shift: [0, 0], lift: 0.035 * Math.sin(Math.PI * clamp((k - 0.74) / 0.26)), press: (move === 'glide' ? 0.9 : 0.3) * (1 - ease(k, 0.68, 0.76) + ease(k, 0.96, 1)), close: 0 };
    }
    case 'circle': {
      const a = k * TAU;
      return { ...still, along: sway(t / (ROUND.circle * 2 * SPOTS)), shift: [CIRCLE * (Math.cos(a) - 1), CIRCLE * Math.sin(a)], press: 0.55 };
    }
    case 'knead': {
      const grip = ease(k, 0.06, 0.4) - ease(k, 0.6, 0.86);
      return { along: spot(round) + (spot(round + 1) - spot(round)) * ease(k, 0.84, 1), shift: [0, 0], lift: 0.004 * grip, press: 0.25 - 0.95 * grip, close: grip };
    }
    case 'press':
    case 'lean': {
      const down = ease(k, 0.02, 0.24) - ease(k, 0.72, 0.88);
      return { along: spot(round) + (spot(round + 1) - spot(round)) * ease(k, 0.88, 1), shift: [0, 0], lift: 0, press: 0.1 + 0.9 * down, close: down };
    }
    case 'tap': {
      // Quick on contact, slower at the top.
      const height = Math.sin(Math.PI * k) ** 0.8;
      return { along: sway(t / (ROUND.tap * 14)), shift: [0, 0], lift: 0.042 * height, press: 0.5 * (1 - clamp(height * 5)), close: 0 };
    }
    case 'roll': return { ...still, along: sway(k), press: 0.7 };
    case 'rest': return { ...still, press: 0.3 + 0.2 * sway(k) };
  }
}
