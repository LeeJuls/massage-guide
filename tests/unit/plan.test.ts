import { describe, expect, it } from 'vitest';
import { buildPlan, byArea, matchVideos, warningSigns, withholdsVideos } from '../../src/domain/plan';
import type { Guide, RedFlag, Technique, Video } from '../../src/domain/schema';

const target = (muscleId: string, priority: number, painTypes: Guide['targets'][number]['painTypes'], techniqueId = 't'): Guide['targets'][number] => ({
  muscleId, priority, painTypes, techniqueId, role: 'local', mechanism: 'local', grade: 'expert', sourceIds: [],
});
const guide: Guide = {
  regionId: 'low-back', redFlagIds: ['see-doctor', 'today', 'emergency', 'unknown'],
  targets: [target('c', 7, ['ache']), target('a', 1, ['ache', 'stiff']), target('b', 3, ['radiating']), target('d', 2, ['ache'], 'missing')],
};
const techniques = new Map([['t', { id: 't' } as Technique]]);

describe('buildPlan', () => {
  it('keeps the targets for the pain type, in priority order', () => {
    expect(buildPlan(guide, 'ache', techniques).map((s) => [s.number, s.target.muscleId])).toEqual([[1, 'a'], [1, 'c']]);
  });
  it('numbers areas, keeps their methods together, and loses none', () => {
    const foot: Guide = { ...guide, regionId: 'foot', targets: [target('soleus', 3, ['ache']), target('gastrocnemius', 2, ['ache']), target('plantar-fascia', 1, ['ache']), target('foot-intrinsics', 4, ['ache'])] };
    const plan = buildPlan(foot, 'ache', techniques);
    expect(plan.map((s) => [s.number, s.role, s.target.muscleId])).toEqual([[1, 'local', 'plantar-fascia'], [1, 'local', 'foot-intrinsics'], [2, 'connected', 'gastrocnemius'], [2, 'connected', 'soleus']]);
    expect(byArea(plan).map((a) => a.length)).toEqual([2, 2]);
  });
  it('offers nothing when no target fits', () => expect(buildPlan(guide, 'sharp', techniques)).toEqual([]));
  it('does not reorder the guide itself', () => {
    buildPlan(guide, 'ache', techniques);
    expect(guide.targets.map((t) => t.muscleId)).toEqual(['c', 'a', 'b', 'd']);
  });
});

it('shows no videos for sharp and radiating pain only', () => {
  expect((['stiff', 'ache', 'sharp', 'radiating'] as const).filter(withholdsVideos)).toEqual(['sharp', 'radiating']);
});

it('lists the most pressing warning signs first, drops none, and skips unknown ones', () => {
  const flags = new Map<string, RedFlag>([['today', { id: 'today', level: 'urgent', sourceIds: [] }], ['see-doctor', { id: 'see-doctor', level: 'doctor', sourceIds: [] }], ['emergency', { id: 'emergency', level: 'emergency', sourceIds: [] }]]);
  expect(warningSigns(guide, flags).map((f) => f.id)).toEqual(['emergency', 'today', 'see-doctor']);
});

describe('matchVideos', () => {
  const v = (youtubeId: string, lang: Video['lang'], muscleIds: string[], regionIds: string[]) => ({ youtubeId, lang, muscleIds, regionIds }) as Video;
  const all = [
    v('en-muscle', 'en', ['psoas-major'], ['hip-front']), v('ko-region', 'ko', ['x'], ['low-back']), v('ko-muscle', 'ko', ['psoas-major'], ['hip-front']),
    v('ko-both', 'ko', ['psoas-major'], ['low-back']), v('ko-other', 'ko', ['y'], ['hand']),
  ];
  const ids = (list: Video[]) => list.map((x) => x.youtubeId);
  it('puts the current language first, then muscle before region', () => {
    expect(ids(matchVideos(all, { lang: 'ko', regionId: 'low-back', muscleId: 'psoas-major' }))).toEqual(['ko-both', 'ko-muscle', 'ko-region', 'en-muscle']);
    expect(ids(matchVideos(all, { lang: 'en', regionId: 'low-back', muscleId: 'psoas-major' }))[0]).toBe('en-muscle');
  });
  it('shows area videos before videos of planned muscles while no step is open', () => {
    expect(ids(matchVideos(all, { lang: 'ko', regionId: 'low-back', planMuscleIds: ['psoas-major'] }))).toEqual(['ko-both', 'ko-region', 'ko-muscle', 'en-muscle']);
    // An area video about a muscle that is itself sore beats one about a connected muscle.
    expect(ids(matchVideos(all, { lang: 'ko', regionId: 'low-back', planMuscleIds: ['psoas-major', 'x'], localMuscleIds: ['x'] }))[0]).toBe('ko-region');
  });
  it('lets the video about fewer areas lead when the scores are equal', () => {
    const two = [v('foot-and-calf', 'ja', ['gastrocnemius'], ['foot', 'calf']), v('calf-only', 'ja', ['gastrocnemius'], ['calf'])];
    expect(ids(matchVideos(two, { lang: 'ja', regionId: 'calf', planMuscleIds: ['gastrocnemius'], localMuscleIds: ['gastrocnemius'] }))).toEqual(['calf-only', 'foot-and-calf']);
  });
});
