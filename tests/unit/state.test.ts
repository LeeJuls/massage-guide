import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { initial, reduce, screenOf, type Action, type State } from '../../src/app/state';
import { warningSigns } from '../../src/domain/plan';
import { PAIN_TYPES, type Guide, type RedFlag } from '../../src/domain/schema';

const guide = { regionId: 'low-back', targets: [], redFlagIds: [] } as unknown as Guide;
const run = (...actions: Action[]): State => actions.reduce(reduce, initial);
const pick: Action = { type: 'pick', pick: { regionId: 'low-back', side: 'L', part: { kind: 'bone', id: 'vertebra-l3' }, point: [0, 1, 0] } };
const sharp: Action = { type: 'pain', pain: 'sharp' };
const ache: Action = { type: 'pain', pain: 'ache' };
const clear: Action = { type: 'clear' };

it('walks pick, pain, warning signs, plan, method and back', () => {
  expect(screenOf(initial, undefined)).toBe('pick');
  expect(screenOf(run(pick), guide)).toBe('pain');
  expect(screenOf(run(pick, ache), guide)).toBe('safety');
  expect(screenOf(run(pick, ache, clear), guide)).toBe('plan');
  expect(screenOf(run(pick, ache, clear, { type: 'open', muscleId: 'a' }), guide)).toBe('method');
  expect(screenOf(run(pick, ache, clear, { type: 'open', muscleId: 'a' }, { type: 'close' }), guide)).toBe('plan');
});

describe('the standing stretches', () => {
  const at = (n: 'list' | 'done' | number): Action => ({ type: 'routine', at: n });
  it('go from the overview through the turns to the end, and home from anywhere', () => {
    expect(screenOf(run(at('list')), undefined)).toBe('routine');
    expect(screenOf(run(at('list'), at(0)), undefined)).toBe('turn');
    expect(screenOf(run(at('done')), undefined)).toBe('finish');
    for (const s of [run(at(3)), run(pick, ache, clear, { type: 'open', muscleId: 'a' })]) expect(reduce(s, { type: 'restart' })).toBe(initial);
  });
  it('forget the pause with the next move, and an answer about pain never leaks in or out', () => {
    expect(run(at(1), { type: 'pause', paused: true }).routine).toEqual({ at: 1, paused: true });
    expect(run(at(1), { type: 'pause', paused: true }, at(2)).routine).toEqual({ at: 2, paused: false });
    expect(run(pick, ache, clear, at('list'))).toEqual({ ...initial, routine: { at: 'list', paused: false } });
    expect(run(at(1), pick).routine).toBeNull();
  });
});

describe('no area and no kind of pain reaches guidance without passing the check', () => {
  const read = <T>(name: string): T[] => ['upper', 'lower'].flatMap((part) => {
    const file = new URL(`../../data/content/${part}/${name}.json`, import.meta.url);
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T[]) : [];
  });
  const guides = read<Guide>('guides');
  const flags = new Map(read<RedFlag>('redflags').map((f) => [f.id, f]));
  const guidance = (s: State, g: Guide) => ['plan', 'method'].includes(screenOf(s, g));

  it('covers every area', () => {
    const regions = JSON.parse(readFileSync(new URL('../../data/regions.json', import.meta.url), 'utf8')) as { id: string }[];
    expect(guides.map((g) => g.regionId).sort()).toEqual(regions.map((r) => r.id).sort());
  });
  it.each(guides.map((g) => [g.regionId, g] as const))('%s', (regionId, g) => {
    expect(warningSigns(g, flags)).toHaveLength(g.redFlagIds.length);
    for (const pain of PAIN_TYPES) {
      const asked = run({ type: 'pick', pick: { regionId, side: 'C' } }, { type: 'pain', pain });
      expect(screenOf(asked, g)).toBe('safety');
      expect(screenOf(reduce(asked, clear), g)).toBe('plan');
    }
  });
  it('whatever else is done, in any order', () => {
    const others: Action[] = [pick, { type: 'side', side: 'R' }, ...PAIN_TYPES.map((pain): Action => ({ type: 'pain', pain })), { type: 'stop', redFlagId: 'x' }, { type: 'undoStop' }, { type: 'open', muscleId: 'a' }, { type: 'close' }, { type: 'changePain' }, { type: 'restart' }];
    // Every state reachable without "none of these", also after an earlier area was cleared and left.
    const seen = new Map<string, State>();
    const queue = [initial, reduce(run(pick, ache, clear), pick), reduce(run(pick, ache, clear), { type: 'side', side: 'R' }), reduce(run(pick, ache, clear), { type: 'stop', redFlagId: 'x' })];
    for (let s = queue.pop(); s; s = queue.pop()) {
      const key = JSON.stringify(s);
      if (seen.has(key)) continue;
      seen.set(key, s);
      queue.push(...others.map((a) => reduce(s!, a)));
    }
    expect(seen.size).toBeGreaterThan(20);
    expect([...seen.values()].filter((s) => guidance(s, guide))).toEqual([]);
  });
});

it('replaces guidance as soon as one warning sign is chosen, also from the plan', () => {
  for (const pain of ['ache', 'sharp'] as const) {
    const s = run(pick, { type: 'pain', pain }, { type: 'clear' }, { type: 'stop', redFlagId: 'x' });
    expect(screenOf(s, guide)).toBe('stop');
    expect(screenOf(reduce(s, { type: 'open', muscleId: 'a' }), guide)).toBe('stop');
  }
});

it('asks again after the side or the place changes, but not after only the pain changes', () => {
  const cleared = run(pick, sharp, clear);
  for (const a of [{ type: 'side', side: 'R' }, pick] as Action[]) expect(reduce(cleared, a).safety).toBe('open');
  expect(screenOf(reduce(cleared, ache), guide)).toBe('plan');
  expect(screenOf([{ type: 'changePain' } as Action, ache].reduce(reduce, cleared), guide)).toBe('plan');
  expect(reduce(cleared, { type: 'restart' })).toEqual(initial);
});

it('does not let a change of pain undo a warning sign', () => {
  const stopped = run(pick, sharp, clear, { type: 'stop', redFlagId: 'x' });
  expect(screenOf([{ type: 'changePain' } as Action, ache].reduce(reduce, stopped), guide)).toBe('safety');
});

it('drops the touched point when the side changes, but keeps the part', () => {
  const s = run(pick, { type: 'side', side: 'R' });
  expect(s.pick).toEqual({ regionId: 'low-back', side: 'R', part: { kind: 'bone', id: 'vertebra-l3' } });
  expect(run(pick, { type: 'side', side: 'L' }).pick?.point).toEqual([0, 1, 0]);
});

it('keeps the face that was looked at when the side changes', () => {
  const hand: Action = { type: 'pick', pick: { regionId: 'hand', side: 'L', point: [0.3, 0.8, 0], look: [0.2, 0, -1] } };
  expect(run(hand, { type: 'side', side: 'R' }).pick).toEqual({ regionId: 'hand', side: 'R', look: [-0.2, 0, -1] });
  expect(run(hand, { type: 'side', side: 'C' }).pick?.look).toEqual([0.2, 0, -1]);
});

it('says so when an area has no guide', () => expect(screenOf(run(pick, sharp), undefined)).toBe('missing'));
