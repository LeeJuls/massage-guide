import { describe, expect, it } from 'vitest';
import { areaAt, placeAt, type Part, type Spot } from '../../src/domain/spot';

const muscle = (id: string, side: Part['side'] = 'L'): Part => ({ kind: 'muscle', id, side });
type Point = Spot['point'];
const at = (part: Part | null, point: Point, over: Partial<Spot> = {}): Spot => ({ part, near: null, level: null, point, ...over });
const back = (part: Part | null, x: number, level: string, y = 1.1) => at(part, [x, y, -0.09], { level });

describe('areaAt', () => {
  it('lets the place decide on the back, where wide sheets cover several areas', () => {
    expect(areaAt(back(muscle('latissimus-dorsi'), 0.06, 'vertebra-l3'))).toBe('low-back');
    expect(areaAt(back(muscle('latissimus-dorsi'), 0.14, 'vertebra-l3'))).toBe('low-back');
    expect(areaAt(back(muscle('latissimus-dorsi'), 0.06, 'vertebra-t10', 1.2))).toBe('mid-back');
    expect(areaAt(back(muscle('trapezius-upper'), 0.05, 'vertebra-t6', 1.32))).toBe('upper-back');
    expect(areaAt(back(muscle('gluteus-maximus'), 0.07, 'vertebra-l5', 1))).toBe('buttock');
  });
  it('calls the nape the neck and the slope beside it the shoulder', () => {
    expect(areaAt(back(muscle('trapezius-upper'), 0.04, 'vertebra-c5', 1.48))).toBe('neck-back');
    expect(areaAt(back(muscle('trapezius-upper'), 0.09, 'vertebra-t1', 1.44))).toBe('shoulder-top');
  });
  it('calls the front the belly although the side muscle reaches across it', () => {
    expect(areaAt(at(muscle('external-oblique'), [0.05, 1.1, 0.1]))).toBe('abdomen');
    expect(areaAt(at(muscle('external-oblique'), [0.13, 1.1, 0.05]))).toBe('side-trunk');
  });
  it('keeps hands, feet and knees whole, whatever tendon lies there', () => {
    expect(areaAt(at(muscle('finger-flexors'), [0.3, 0.75, 0.05]))).toBe('hand');
    expect(areaAt(at(muscle('toe-extensors'), [0.1, 0.03, 0.12]))).toBe('foot');
    expect(areaAt(at(null, [0.1, 0.44, 0.05], { near: { kind: 'bone', id: 'femur', side: 'L' } }))).toBe('knee');
    expect(areaAt(at(muscle('wrist-flexors'), [0.27, 1, 0.02]))).toBe('forearm-inner');
  });
  it('knows no area far from the body', () => expect(areaAt(at(null, [0, 1, 0.1]))).toBeNull());
});

describe('placeAt', () => {
  it('chooses a whole area and its side, never a single muscle', () => {
    expect(placeAt(at(muscle('wrist-flexors', 'R'), [-0.27, 1, 0.02]))).toEqual({ regionId: 'forearm-inner', side: 'R' });
    expect(placeAt(at(muscle('pectoralis-major'), [0.08, 1.3, 0.1]))).toEqual({ regionId: 'chest', side: 'L' });
  });
  it('means both sides on the midline', () => expect(placeAt(at(muscle('rectus-abdominis'), [0.005, 1.1, 0.1]))).toEqual({ regionId: 'abdomen', side: 'C' }));
  it('adds the vertebra at that height on the row of the spine', () => {
    const l4 = { regionId: 'low-back', side: 'C', part: { kind: 'bone', id: 'vertebra-l4' } };
    expect(placeAt(back(muscle('latissimus-dorsi'), 0.01, 'vertebra-l4'))).toEqual(l4);
    expect(placeAt(back(null, -0.02, 'vertebra-l4'))).toEqual(l4);
    expect(placeAt(back(muscle('latissimus-dorsi', 'R'), -0.06, 'vertebra-l3'))).toEqual({ regionId: 'low-back', side: 'R' });
  });
  it('chooses single muscles once the layers are open', () => {
    expect(placeAt(back(muscle('lumbar-multifidus'), 0.02, 'vertebra-l4'), true)).toEqual({ regionId: 'low-back', side: 'L', part: { kind: 'muscle', id: 'lumbar-multifidus' } });
  });
});
