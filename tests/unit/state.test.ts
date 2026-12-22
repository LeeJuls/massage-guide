import { expect, it } from 'vitest';
import { initial, reduce, screenOf, type Action, type State } from '../../src/app/state';
import type { Guide } from '../../src/domain/schema';

const guide = { regionId: 'low-back', targets: [], redFlagIds: [] } as unknown as Guide;
const run = (...actions: Action[]): State => actions.reduce(reduce, initial);
const pick: Action = { type: 'pick', pick: { regionId: 'low-back', side: 'L', part: { kind: 'bone', id: 'vertebra-l3' }, point: [0, 1, 0] } };
const sharp: Action = { type: 'pain', pain: 'sharp' };

it('walks pick, pain, plan, method and back', () => {
  expect(screenOf(initial, undefined)).toBe('pick');
  expect(screenOf(run(pick), guide)).toBe('pain');
  expect(screenOf(run(pick, { type: 'pain', pain: 'ache' }), guide)).toBe('plan');
  expect(screenOf(run(pick, { type: 'pain', pain: 'ache' }, { type: 'open', muscleId: 'a' }), guide)).toBe('method');
  expect(screenOf(run(pick, { type: 'pain', pain: 'ache' }, { type: 'open', muscleId: 'a' }, { type: 'close' }), guide)).toBe('plan');
});

it('never reaches guidance for sharp or radiating pain before the check is passed', () => {
  expect(screenOf(run(pick, sharp), guide)).toBe('safety');
  expect(screenOf(run(pick, sharp, { type: 'open', muscleId: 'a' }), guide)).toBe('safety');
  expect(screenOf(run(pick, sharp, { type: 'clear' }), guide)).toBe('plan');
});

it('replaces guidance as soon as one warning sign is chosen, also from the plan', () => {
  for (const pain of ['ache', 'sharp'] as const) {
    const s = run(pick, { type: 'pain', pain }, { type: 'clear' }, { type: 'stop', redFlagId: 'x' });
    expect(screenOf(s, guide)).toBe('stop');
    expect(screenOf(reduce(s, { type: 'open', muscleId: 'a' }), guide)).toBe('stop');
  }
});

it('asks the warning signs again after the side, the pain or the place changes', () => {
  const cleared = run(pick, sharp, { type: 'clear' });
  for (const a of [{ type: 'side', side: 'R' }, sharp, pick] as Action[]) expect(reduce(cleared, a).safety).toBe('open');
  expect(reduce(cleared, { type: 'restart' })).toEqual(initial);
});

it('drops the touched point when the side changes, but keeps the part', () => {
  const s = run(pick, { type: 'side', side: 'R' });
  expect(s.pick).toEqual({ regionId: 'low-back', side: 'R', part: { kind: 'bone', id: 'vertebra-l3' } });
  expect(run(pick, { type: 'side', side: 'L' }).pick?.point).toEqual([0, 1, 0]);
});

it('says so when an area has no guide', () => expect(screenOf(run(pick, sharp), undefined)).toBe('missing'));
