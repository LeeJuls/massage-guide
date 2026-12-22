import { describe, expect, it } from 'vitest';
import { boneById, muscles } from '../../src/domain/content';
import { fitDistance, placeNames, planDirection, spreadLabels, viewDirection, type V3 } from '../../src/engine/framing';
import { parseNodeName } from '../../src/engine/naming';
import { coveringParts, type PeelPart } from '../../src/engine/peel';
import { areaMuscles, highlightsFor } from '../../src/features/body/highlights';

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
  it('looks from the side, towards the pain, when targets are on both faces', () => {
    const [x, , z] = planDirection('back', ['back', 'front'], 'R');
    expect(x).toBeLessThan(-0.5); expect(z).toBeLessThan(0);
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

it('puts names on the outer side, and leaves out a name that would cover another', () => {
  const marks = [{ x: 180, y: 100 }, { x: 220, y: 100 }];
  expect(placeNames(marks.map((m) => ({ ...m, width: 90 })), marks, 400)).toEqual(['left', 'right']);
  const stack = [{ x: 200, y: 100 }, { x: 200, y: 112 }, { x: 200, y: 124 }];
  expect(placeNames(stack.map((m) => ({ ...m, width: 90 })), stack, 400)).toEqual(['right', 'left', null]);
  expect(placeNames([{ x: 380, y: 50, width: 90 }], [{ x: 380, y: 50 }], 400)).toEqual(['left']);
});

describe('highlights', () => {
  const view = () => 'back' as const;
  const step = { number: 1, target: { muscleId: 'rectus-femoris', role: 'connected' }, technique: {} } as never;
  const pick = { regionId: 'low-back', side: 'L' as const, part: { kind: 'bone' as const, id: 'vertebra-l3' } };
  it('shows targets only where guidance may be shown', () => {
    for (const s of ['pain', 'safety', 'stop'] as const) expect(highlightsFor(pick, s, [step], muscles, view).map((h) => h.role)).toEqual(['pain']);
    expect(highlightsFor(pick, 'plan', [step], muscles, view).map((h) => h.role)).toEqual(['pain', 'connected']);
  });
  it('stands for a whole area with its muscles nearest the skin', () => {
    expect(areaMuscles(muscles, 'low-back').map((m) => m.id)).toEqual(['lumbar-erectors']);
    expect(new Set(muscles.map((m) => m.regionId)).size).toBe(30);
  });
});
