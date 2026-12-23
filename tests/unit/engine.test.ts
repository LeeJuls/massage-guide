import { describe, expect, it } from 'vitest';
import { boneById } from '../../src/domain/content';
import { curve, fitDistance, placeNames, planDirection, spreadLabels, viewDirection, type V3, type ViewName } from '../../src/engine/framing';
import { parseNodeName } from '../../src/engine/naming';
import { coveringParts, type PeelPart } from '../../src/engine/peel';
import { areasFor, highlightsFor, markOf, spineAround } from '../../src/features/body/highlights';

it('reads the node names of the model contract', () => {
  expect(parseNodeName('muscle__psoas-major__L')).toEqual({ kind: 'muscle', id: 'psoas-major', side: 'L' });
  expect(parseNodeName('bone__vertebra-l3__C')).toEqual({ kind: 'bone', id: 'vertebra-l3', side: 'C' });
  expect(parseNodeName('context__skin')).toEqual({ kind: 'context', id: 'skin', side: 'C' });
  for (const bad of ['Psoas major', 'muscle__x', 'muscle__x__Q', '']) expect(parseNodeName(bad)).toBeNull();
  expect(boneById.get('vertebra-l3')?.regionId).toBe('low-back');
});

describe('coveringParts', () => {
  const part = (key: string, layer: number, min: V3, max: V3): PeelPart => ({ key, layer, min, max });
  const psoas = part('psoas', 3, [0, 0.9, -0.02], [0.1, 1.1, 0.04]);
  const abs = part('abs', 1, [0, 0.9, 0.08], [0.1, 1.2, 0.1]);
  const glute = part('glute', 1, [0, 0.8, -0.14], [0.15, 1, -0.05]);
  const shin = part('shin', 1, [0, 0.1, 0.05], [0.1, 0.4, 0.1]);
  const all = [psoas, abs, glute, shin];
  it('finds what lies in front, as seen from the side the muscle is looked at', () => {
    expect([...coveringParts(all, new Map([['psoas', [0, 0, 1] as V3]]))]).toEqual(['abs']);
    expect([...coveringParts(all, new Map([['psoas', [0, 0, -1] as V3]]))]).toEqual(['glute']);
  });
  it('finds a deep muscle further forward, but never surface neighbours', () => {
    const wall = part('wall', 3, [0, 0.9, 0], [0.1, 1.2, 0.09]);
    const quad = part('quad', 1, [0, 0.5, 0], [0.1, 0.9, 0.1]);
    const vastus = part('vastus', 1, [0.05, 0.5, 0], [0.15, 0.9, 0.06]);
    expect([...coveringParts([psoas, wall], new Map([['psoas', [0, 0, 1] as V3]]))]).toEqual(['wall']);
    expect(coveringParts([quad, vastus], new Map([['vastus', [0, 0, 1] as V3]])).size).toBe(0);
  });
  it('lets a shown surface muscle give way to a shown deep one, but never the other way round', () => {
    expect([...coveringParts(all, new Map([['psoas', [0, 0, 1] as V3], ['abs', [0, 0, 1] as V3]]))]).toEqual(['abs']);
  });
});

describe('camera', () => {
  it('sees the left side from +X', () => { expect(viewDirection('side', 'L')[0]).toBe(1); expect(viewDirection('side', 'R')[0]).toBe(-1); });
  it('takes the straight view of the painful side when it shows as many marks as any other', () => {
    const [x, , z] = planDirection('back', ['back', 'back', 'back', 'front'], 'L');
    expect(Math.abs(x)).toBeLessThan(0.2); expect(z).toBeLessThan(-0.9);
  });
  it('turns towards the side when that shows one more, and to the painful side of the body', () => {
    const [x, , z] = planDirection('back', ['back', 'side', 'front'], 'R');
    expect(x).toBeLessThan(-0.5); expect(z).toBeLessThan(-0.5);
  });
  it('never turns away the face that was touched', () => {
    for (const targets of [['front', 'front', 'front'], ['side', 'front'], ['bottom', 'back']] as ViewName[][]) {
      const back = planDirection('front', targets, 'L', [0, 0, -1]);
      expect(back[2]).toBeLessThan(-0.4);
    }
    expect(planDirection('bottom', [], 'L', [0, 0.05, 1])[2]).toBeGreaterThan(0.99);
  });
  it('shows a sole and the calves together from low behind', () => {
    const [, y, z] = planDirection('bottom', ['back', 'bottom', 'back'], 'L');
    expect(y).toBeLessThan(-0.3); expect(z).toBeLessThan(-0.3);
  });
  it.each([[0.5], [1], [2]])('fits every corner at aspect %s', (aspect) => {
    const corners: V3[] = [-0.3, 0.3].flatMap((x) => [0, 1.7].flatMap((y) => [-0.1, 0.1].map((z): V3 => [x, y, z])));
    const d = fitDistance(corners, [0, 0.85, 0], [0, 0, 1], 26, aspect, 1);
    const tan = Math.tan((13 * Math.PI) / 180);
    for (const [x, y, z] of corners) { expect(Math.abs(y - 0.85) / (d - z)).toBeLessThanOrEqual(tan + 1e-9); expect(Math.abs(x) / (d - z)).toBeLessThanOrEqual(tan * aspect + 1e-9); }
  });
});

it('spreads labels apart, inside the box and clear of the pain mark', () => {
  const pain = { x: 100, y: 100 };
  const out = spreadLabels([pain, pain, { x: 104, y: 98 }, { x: 3, y: 3 }], 42, { w: 400, h: 400, pad: 24 }, [pain]);
  expect(out).toHaveLength(4);
  const all = [...out, pain];
  all.forEach((a, i) => all.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(40)));
  for (const p of out) expect(Math.min(p.x, p.y)).toBeGreaterThanOrEqual(24);
});

it('moves labels out of the controls and still keeps them apart', () => {
  const controls = { x0: 10, y0: 330, x1: 250, y1: 380 };
  const out = spreadLabels([{ x: 100, y: 350 }, { x: 110, y: 352 }, { x: 240, y: 340 }], 42, { w: 400, h: 400, pad: 24 }, [], [controls]);
  for (const p of out) expect(p.x > controls.x0 && p.x < controls.x1 && p.y > controls.y0 && p.y < controls.y1).toBe(false);
  out.forEach((a, i) => out.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(40)));
});

it('bends the connecting line outwards and ends it on both marks', () => {
  for (const [from, to, side] of [[{ x: 60, y: 0 }, { x: 60, y: 100 }, 1], [{ x: 40, y: 100 }, { x: 40, y: 0 }, -1]] as const) {
    const line = curve(from, to, 50);
    expect([line[0], line.at(-1)]).toEqual([from, to]);
    expect(Math.sign(line[12]!.x - from.x)).toBe(side);
  }
});

it('puts names on the outer side, and leaves out a name that would cover another', () => {
  const marks = [{ x: 180, y: 100 }, { x: 220, y: 100 }];
  expect(placeNames(marks.map((m) => ({ ...m, width: 90 })), marks, 400)).toEqual(['left', 'right']);
  const stack = [{ x: 200, y: 100 }, { x: 200, y: 112 }, { x: 200, y: 124 }];
  expect(placeNames(stack.map((m) => ({ ...m, width: 90 })), stack, 400)).toEqual(['right', 'left', null]);
  expect(placeNames([{ x: 380, y: 50, width: 90 }], [{ x: 380, y: 50 }], 400)).toEqual(['left']);
});

describe('what is coloured', () => {
  const view = () => 'back' as const;
  const step = { number: 1, regionId: 'thigh-front', role: 'connected', target: { muscleId: 'rectus-femoris' }, technique: {} } as never;
  const pick = { regionId: 'low-back', side: 'L' as const };
  const pain = { id: 'low-back', side: 'L', role: 'pain' };
  it('is the painful area, and targets only where guidance may be shown', () => {
    for (const s of ['pain', 'safety', 'stop'] as const) expect(areasFor(pick, s, [step])).toEqual([pain]);
    expect(areasFor(pick, 'plan', [step, step])).toEqual([pain, { id: 'thigh-front', side: 'L', role: 'connected' }]);
    expect(areasFor(null, 'pick', [])).toEqual([]);
  });
  it('is a single muscle only in a method, or when it was asked for by name', () => {
    expect(highlightsFor(pick, 'plan', step, view)).toEqual([]);
    expect(highlightsFor(pick, 'method', step, view)).toEqual([{ kind: 'muscle', id: 'rectus-femoris', side: 'L', role: 'connected', view: 'back' }]);
    expect(areasFor(pick, 'method', [step])).toEqual([{ ...pain, faint: true }]);
    const named = { ...pick, part: { kind: 'muscle' as const, id: 'lumbar-multifidus' } };
    expect(areasFor(named, 'pain', [])).toEqual([]);
    expect(highlightsFor(named, 'pain', undefined, view)).toHaveLength(1);
  });
  it('shows only the vertebrae of the area and one neighbour at each end', () => {
    expect(spineAround('low-back')).toEqual({ core: ['vertebra-l1', 'vertebra-l2', 'vertebra-l3', 'vertebra-l4', 'vertebra-l5'], ends: ['vertebra-t12'] });
    expect(spineAround('mid-back')?.ends).toEqual(['vertebra-t7', 'vertebra-l1']);
    expect(spineAround('thigh-front')).toBeNull();
  });
  it('marks one of two hands, the middle of a back, and the face that was touched', () => {
    expect(markOf('hand', 'C')).toEqual({ side: 'L', dir: [0, 0, 1] });
    expect(markOf('low-back', 'C')).toEqual({ side: 'C', dir: [0, 0, -1] });
    expect(markOf('hand', 'R', [0, 0, -1])).toEqual({ side: 'R', dir: [0, 0, -1] });
  });
});
