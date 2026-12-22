import type { Clip } from '../../domain/schema.ts';
import type { V3 } from '../framing.ts';
import { FINGER_LINE, FINGERS, THUMB_LINE, type Finger, type JointName } from './skeleton.ts';

/** Angles in degrees. Fingers: knuckle, middle joint, end joint. */
export interface Pose {
  fingers: Record<Finger, readonly [number, number, number]>;
  /** Fan of the fingers around the middle one; 1 is relaxed, 0 closed. */
  fan: number;
  /** Base of the thumb: towards the palm, across it; then its two joints. */
  thumb: readonly [number, number, number, number];
  /** Positive bends the back of the hand towards the forearm. */
  wrist: number;
  elbow: number;
  /** The point that touches the body, at rest, on the bone that carries it, and the direction in which it presses. */
  touch: { bone: JointName; at: V3; down: V3 };
}

const all = (a: number, b: number, c: number): Pose['fingers'] => Object.fromEntries(FINGERS.map((f) => [f, [a, b, c]])) as unknown as Pose['fingers'];
const under = (p: V3, drop: number): V3 => [p[0], p[1] - drop, p[2]];
const DOWN: V3 = [0, -1, 0];

type Actor = Clip['actor'];
export type HandActor = Exclude<Actor, 'ball' | 'roller' | 'towel'>;
export const isHand = (a: Actor): a is HandActor => a !== 'ball' && a !== 'roller' && a !== 'towel';

/** `open` is the hand before contact, `closed` at the strongest moment. Only the grip differs much. */
export const POSES: Record<HandActor, { open: Pose; closed: Pose }> = {
  fingers: same({
    fingers: { index: [26, 22, 12], middle: [28, 24, 13], ring: [30, 28, 16], little: [34, 36, 22] }, fan: 0.35,
    thumb: [8, 6, 14, 12], wrist: 38, elbow: 0,
    touch: { bone: 'middle3', at: under(FINGER_LINE.middle[3], 0.0072), down: [0, -0.82, 0.57] },
  }),
  palm: same({
    fingers: { index: [4, 8, 5], middle: [4, 8, 5], ring: [4, 9, 6], little: [4, 11, 7] }, fan: 0.75,
    thumb: [-4, -8, 6, 4], wrist: 32, elbow: 0,
    touch: { bone: 'hand', at: [-0.002, -0.0135, 0.062], down: DOWN },
  }),
  thumb: same({
    fingers: { index: [46, 48, 26], middle: [50, 52, 28], ring: [54, 54, 30], little: [56, 54, 30] }, fan: 0.4,
    thumb: [-6, -14, 4, -10], wrist: 12, elbow: 0,
    touch: { bone: 'thumb3', at: [THUMB_LINE[3][0] - 0.0035, THUMB_LINE[3][1] - 0.007, THUMB_LINE[3][2] - 0.004], down: [-0.3, -0.86, 0.3] },
  }),
  grip: {
    open: {
      fingers: { index: [34, 26, 14], middle: [36, 28, 15], ring: [37, 30, 16], little: [38, 32, 18] }, fan: 0.5,
      thumb: [26, -6, 4, 4], wrist: 24, elbow: 0,
      touch: { bone: 'hand', at: [0.012, -0.014, 0.076], down: DOWN },
    },
    closed: {
      fingers: { index: [50, 38, 20], middle: [52, 40, 22], ring: [53, 42, 22], little: [54, 44, 24] }, fan: 0.3,
      thumb: [38, 4, 12, 10], wrist: 24, elbow: 0,
      touch: { bone: 'hand', at: [0.012, -0.014, 0.076], down: DOWN },
    },
  },
  fist: same({
    fingers: { index: [74, 98, 58], middle: [77, 100, 60], ring: [79, 101, 60], little: [81, 100, 60] }, fan: 0,
    thumb: [26, 44, 34, 40], wrist: 4, elbow: 0,
    // The soft edge below the little finger, as when knocking on a table.
    touch: { bone: 'hand', at: [-0.0415, -0.008, 0.05], down: [-1, -0.12, 0] },
  }),
  forearm: same({
    fingers: all(24, 34, 20), fan: 0.5, thumb: [10, 6, 14, 12], wrist: 6, elbow: 96,
    touch: { bone: 'forearm', at: [0, -0.0285, -0.19], down: DOWN },
  }),
};

function same(pose: Pose): { open: Pose; closed: Pose } { return { open: pose, closed: pose }; }
