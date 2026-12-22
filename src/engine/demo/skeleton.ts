import type { V3 } from '../framing.ts';

/**
 * Joints of the demonstrating arm, in metres, at rest: a flat right hand with the palm facing -Y, fingers along +Z and the thumb
 * on +X, on a straight arm. The wrist is the origin. `tools/model/hand.ts` builds the mesh around these joints.
 */
export interface Joint { name: JointName; parent: JointName | null; at: V3; /** Turning around this axis by a positive angle bends the joint towards the palm. */ bend: V3 }

export const FINGERS = ['index', 'middle', 'ring', 'little'] as const;
export type Finger = (typeof FINGERS)[number];
export type JointName = 'hand' | 'thumb1' | 'thumb2' | 'thumb3' | 'forearm' | 'upper' | `${Finger}${1 | 2 | 3}`;

/** Knuckle, two finger joints and the centre of the fingertip. */
export const FINGER_LINE: Record<Finger, readonly [V3, V3, V3, V3]> = {
  index: [[0.0255, 0.0005, 0.089], [0.0285, 0.0005, 0.133], [0.03, 0, 0.1585], [0.0305, -0.001, 0.177]],
  middle: [[0.0035, 0.003, 0.0935], [0.004, 0.003, 0.1425], [0.0042, 0.0025, 0.172], [0.0042, 0.001, 0.1925]],
  ring: [[-0.0165, 0.001, 0.0885], [-0.019, 0.001, 0.134], [-0.0205, 0.0005, 0.162], [-0.021, -0.0005, 0.1815]],
  little: [[-0.0345, -0.003, 0.0795], [-0.039, -0.003, 0.114], [-0.0418, -0.0035, 0.135], [-0.0432, -0.0045, 0.152]],
};
/** Base of the thumb, its two joints and the centre of its tip. */
export const THUMB_LINE: readonly [V3, V3, V3, V3] = [[0.021, -0.009, 0.019], [0.0465, -0.0165, 0.051], [0.0595, -0.0205, 0.081], [0.0665, -0.0225, 0.104]];
export const ELBOW: V3 = [0, 0, -0.255];
export const SHOULDER_END: V3 = [0, 0.004, -0.44];

const X: V3 = [1, 0, 0];
/** The thumb closes towards the index finger and the palm at once. */
const THUMB_BEND: V3 = [0.44, -0.82, -0.36];

export const JOINTS: readonly Joint[] = [
  { name: 'hand', parent: null, at: [0, 0, 0], bend: X },
  ...FINGERS.flatMap((f): Joint[] => [
    { name: `${f}1`, parent: 'hand', at: FINGER_LINE[f][0], bend: X },
    { name: `${f}2`, parent: `${f}1`, at: FINGER_LINE[f][1], bend: X },
    { name: `${f}3`, parent: `${f}2`, at: FINGER_LINE[f][2], bend: X },
  ]),
  { name: 'thumb1', parent: 'hand', at: THUMB_LINE[0], bend: THUMB_BEND },
  { name: 'thumb2', parent: 'thumb1', at: THUMB_LINE[1], bend: THUMB_BEND },
  { name: 'thumb3', parent: 'thumb2', at: THUMB_LINE[2], bend: THUMB_BEND },
  { name: 'forearm', parent: 'hand', at: [0, 0, 0], bend: X },
  { name: 'upper', parent: 'forearm', at: ELBOW, bend: X },
];
