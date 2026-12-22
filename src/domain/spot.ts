import { boneById, muscleById } from './content';
import type { Side } from './plan';

export interface Part { kind: 'muscle' | 'bone'; id: string; side: Side }

/** What lies under the pointer on the closed body. Bones are not visible there, so the viewer reports which ones are close. */
export interface Spot {
  /** The visible part that was hit; null on the smooth filler of the mannequin. */
  part: Part | null;
  /** The named part closest to the point, when only the filler was hit. */
  near: Part | null;
  /** The vertebra at this height, when the point is on the back. */
  level: string | null;
  point: readonly [number, number, number];
}

export interface Place { regionId: string; side: Side; part?: { kind: 'muscle' | 'bone'; id: string } }

/** Half the width of the row of spinous processes, in metres. */
const SPINE = 0.028;
/** Sheets that run over several areas of the back. Where they are touched says more than their name. */
const SHEET = /^(latissimus-dorsi|trapezius-(upper|middle|lower))$/;
/** Down to here the trapezius belongs to the shoulders and the upper back. */
const NECKLINE = /-(c\d|t[1-3])$/;

/**
 * Turns a touched point into a choice. On the lower back the latissimus covers everything, but someone who points there means
 * the lower back: near the middle the vertebra at that height is chosen, further out the area it belongs to.
 */
export function placeAt({ part, near, level, point: [x] }: Spot): Place | null {
  const muscle = part?.kind === 'muscle' ? muscleById.get(part.id) : undefined;
  const sheet = part !== null && SHEET.test(part.id);
  const spine = level !== null ? boneById.get(level) : undefined;
  if (spine && level && (part === null || muscle?.layer === 1)) {
    if (Math.abs(x) < SPINE) return { regionId: spine.regionId, side: 'C', part: { kind: 'bone', id: level } };
    if (sheet && muscle!.regionId !== spine.regionId && !NECKLINE.test(level)) return { regionId: spine.regionId, side: x > 0 ? 'L' : 'R' };
  }
  const found = part ?? near;
  const regionId = found && (found.kind === 'muscle' ? muscleById : boneById).get(found.id)?.regionId;
  return found && regionId ? { regionId, side: found.side, part: { kind: found.kind, id: found.id } } : null;
}
