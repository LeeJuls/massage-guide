import { boneById, muscleById } from './content';
import type { Side } from './plan';

export interface Part { kind: 'muscle' | 'bone'; id: string; side: Side }

type Point = readonly [number, number, number];

/** What lies under the pointer on the closed body. Bones are not visible there, so the viewer reports which ones are close. */
export interface Spot {
  /** The visible part that was hit; null on the smooth filler of the mannequin. */
  part: Part | null;
  /** The named part closest to the point, when only the filler was hit. */
  near: Part | null;
  /** The vertebra at this height, when the point is on the back. */
  level: string | null;
  point: Point;
  /** From the body towards the camera, at the moment of the touch. */
  look?: Point;
}

export interface Place { regionId: string; side: Side; part?: { kind: 'muscle' | 'bone'; id: string } }

/** Half the width of the row of spinous processes, in metres. */
const SPINE = 0.028;
/** Closer to the middle than this, a touch means both sides. */
const MIDDLE = 0.012;
/** The trapezius and the broad back muscle run over several areas. Where they are touched says more than their name. */
const SHEET = /^(latissimus-dorsi|trapezius-(upper|middle|lower))$/;
const SIDE = /^(external|internal)-oblique$/;
/** Heights and widths on the resting model, in metres. Only used where names do not follow what people call that place. */
const AT = {
  /** Below the wrist, outside the thighs. Tendons of the forearm run to the fingertips. */
  hand: { below: 0.875, outside: 0.21 },
  /** Below the ankle. Tendons of the lower leg run to the toes. */
  foot: 0.088,
  knee: { from: 0.4, to: 0.495 },
  /** Half the width of the belly, seen from the front. */
  belly: 0.095,
  /** The trapezius: the nape above, then the top of the shoulders, then the back. */
  nape: { above: 1.49, half: 0.055 },
  shoulders: 1.405,
  /** Down to here the back is the upper back. */
  blades: 1.295,
  /** Below the last vertebra the broad back muscle ends in a sheet over the sacrum. */
  sacrum: 1.02,
} as const;

/**
 * The area that a point of the skin belongs to. People know the belly, the nape and the lower back, not the sheets of muscle
 * that cover them: the side muscle reaches across the belly, and the broad back muscle covers the lower back.
 * The body is coloured by this rule and touches are answered by it, so what lights up is what is chosen.
 */
export function areaAt({ part, near, level, point: [x, y, z] }: Omit<Spot, 'look'>): string | null {
  const found = part ?? near;
  if (!found) return level !== null && Math.abs(x) < SPINE ? (boneById.get(level)?.regionId ?? null) : null;
  const home = (found.kind === 'muscle' ? muscleById : boneById).get(found.id)?.regionId ?? null;
  const off = Math.abs(x);
  if (y < AT.foot) return 'foot';
  if (off > AT.hand.outside && y < AT.hand.below) return 'hand';
  if (off < AT.hand.outside && y > AT.knee.from && y < AT.knee.to) return 'knee';
  if (y < AT.knee.from && home?.startsWith('thigh')) return 'shin';
  if (z > 0) return SIDE.test(found.id) && off < AT.belly ? 'abdomen' : home;
  if (home === 'abdomen') return 'side-trunk';

  const spine = level !== null ? boneById.get(level)?.regionId : undefined;
  const surface = part === null || muscleById.get(part.id)?.layer === 1;
  if (spine && surface && off < SPINE) return spine;
  if (home === 'mid-back' && y < AT.sacrum) return 'low-back';
  if (!SHEET.test(found.id)) return home === 'shoulder-top' && y < AT.shoulders ? 'shoulder-back' : home;
  if (y > AT.nape.above || (spine === 'neck-back' && off < AT.nape.half)) return 'neck-back';
  if (y > AT.shoulders) return off < AT.nape.half && spine ? spine : 'shoulder-top';
  if (spine === 'low-back') return spine;
  return off < 0.1 && spine ? spine : home === 'mid-back' && y > AT.blades ? 'upper-back' : home;
}

/**
 * Turns a touched point into a choice: a whole area, and on the row of the spine also the vertebra, which people know by number.
 * Single muscles are only chosen in `detail`, when someone has opened the layers to look for them.
 */
export function placeAt(spot: Spot, detail = false): Place | null {
  const { part, level, point: [x] } = spot;
  if (detail && part) {
    const regionId = (part.kind === 'muscle' ? muscleById : boneById).get(part.id)?.regionId;
    return regionId ? { regionId, side: part.side, part: { kind: part.kind, id: part.id } } : null;
  }
  const regionId = areaAt(spot);
  if (!regionId) return null;
  if (level && Math.abs(x) < SPINE && boneById.get(level)?.regionId === regionId) return { regionId, side: 'C', part: { kind: 'bone', id: level } };
  return { regionId, side: Math.abs(x) < MIDDLE ? 'C' : x > 0 ? 'L' : 'R' };
}
