import { describe, expect, it } from 'vitest';
import { placeAt, type Part, type Spot } from '../../src/domain/spot';

const muscle = (id: string, side: Part['side'] = 'L'): Part => ({ kind: 'muscle', id, side });
const at = (over: Partial<Spot>, x = 0): Spot => ({ part: null, near: null, level: null, point: [x, 1, -0.09], ...over });

describe('placeAt', () => {
  it('chooses the vertebra at that height near the middle of the back', () => {
    const l4 = { regionId: 'low-back', side: 'C', part: { kind: 'bone', id: 'vertebra-l4' } };
    expect(placeAt(at({ part: muscle('latissimus-dorsi'), level: 'vertebra-l4' }, 0.01))).toEqual(l4);
    expect(placeAt(at({ level: 'vertebra-l4' }, -0.02))).toEqual(l4);
  });
  it('lets the place, not the wide muscle on top, decide the area further out', () => {
    expect(placeAt(at({ part: muscle('latissimus-dorsi', 'R'), level: 'vertebra-l3' }, -0.06))).toEqual({ regionId: 'low-back', side: 'R' });
    expect(placeAt(at({ part: muscle('trapezius-upper'), level: 'vertebra-t6' }, 0.05))).toEqual({ regionId: 'upper-back', side: 'L' });
  });
  it('keeps the muscle where it is at home, and every other muscle everywhere', () => {
    expect(placeAt(at({ part: muscle('latissimus-dorsi'), level: 'vertebra-t10' }, 0.06))?.part?.id).toBe('latissimus-dorsi');
    expect(placeAt(at({ part: muscle('trapezius-upper'), level: 'vertebra-t1' }, 0.08))?.regionId).toBe('shoulder-top');
    expect(placeAt(at({ part: muscle('gluteus-maximus'), level: 'vertebra-l5' }, 0.07))?.regionId).toBe('buttock');
  });
  it('leaves deep muscles beside the spine selectable once the layers above are open', () => {
    expect(placeAt(at({ part: muscle('lumbar-multifidus'), level: 'vertebra-l4' }, 0.02))?.part?.id).toBe('lumbar-multifidus');
  });
  it('uses the nearest named part on the smooth filler, or nothing', () => {
    expect(placeAt(at({ near: { kind: 'bone', id: 'patella', side: 'R' } }))).toEqual({ regionId: 'knee', side: 'R', part: { kind: 'bone', id: 'patella' } });
    expect(placeAt(at({}))).toBeNull();
  });
});
