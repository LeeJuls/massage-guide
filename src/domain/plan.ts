import type { Grade, Guide, Lang, PainType, RedFlag, Technique, Video } from './schema';

export type Side = 'L' | 'R' | 'C';
export type Target = Guide['targets'][number];

/** Order in which the four choices are shown: mildest first. */
export const PAIN_ORDER = ['stiff', 'ache', 'sharp', 'radiating'] as const satisfies readonly PainType[];

/** Pain for which no video is shown: videos are tagged by muscle, not by how hard they press. */
export const withholdsVideos = (pain: PainType): boolean => pain === 'sharp' || pain === 'radiating';

export interface PlanStep {
  /** Position in the plan, 1-based. This is the number shown on the body and in the list. */
  number: number;
  target: Target;
  technique: Technique;
}

/** Targets offered for this pain type, first things first. Targets without a method are never offered. */
export function buildPlan(guide: Guide, pain: PainType, techniques: ReadonlyMap<string, Technique>): PlanStep[] {
  return guide.targets
    .filter((t) => t.painTypes.includes(pain))
    .sort((a, b) => a.priority - b.priority)
    .flatMap((target) => {
      const technique = techniques.get(target.techniqueId);
      return technique ? [{ target, technique }] : [];
    })
    .map((s, i) => ({ number: i + 1, ...s }));
}

/** Most pressing first. Typed by level, so a level added to the schema cannot be forgotten here. */
const URGENCY: Record<RedFlag['level'], number> = { emergency: 0, urgent: 1, doctor: 2 };
export const LEVELS = (Object.keys(URGENCY) as RedFlag['level'][]).sort((a, b) => URGENCY[a] - URGENCY[b]);

/** The guide's warning signs, most pressing first, otherwise in the author's order. */
export function warningSigns(guide: Guide, redFlags: ReadonlyMap<string, RedFlag>): RedFlag[] {
  return guide.redFlagIds.flatMap((id) => redFlags.get(id) ?? []).sort((a, b) => URGENCY[a.level] - URGENCY[b.level]);
}

/**
 * Matching videos: the current language first. While a method is open, its own muscle leads; otherwise the painful area does,
 * and a video about a connected muscle comes last.
 */
export function matchVideos(
  videos: readonly Video[],
  want: { lang: Lang; regionId: string; muscleId?: string | undefined; planMuscleIds?: readonly string[]; localMuscleIds?: readonly string[] },
): Video[] {
  const score = (v: Video): number => {
    let s = 0;
    if (want.muscleId && v.muscleIds.includes(want.muscleId)) s += 8;
    if (v.regionIds.includes(want.regionId)) s += 4;
    if (!want.muscleId && want.localMuscleIds?.some((m) => v.muscleIds.includes(m))) s += 2;
    if (!want.muscleId && want.planMuscleIds?.some((m) => v.muscleIds.includes(m))) s += 1;
    return s;
  };
  return videos
    .map((video) => ({ video, s: score(video), own: video.lang === want.lang ? 1 : 0 }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.own - a.own || b.s - a.s || a.video.regionIds.length - b.video.regionIds.length)
    .map((x) => x.video);
}

/** Total hands-on time of a method, in seconds. */
export const totalSeconds = (t: Pick<Technique, 'durationSec' | 'sets'>): number => t.durationSec * t.sets;

/** Weakest first, so the index is the number of filled bars minus one. */
export const GRADES_BY_STRENGTH = ['expert', 'limited', 'moderate', 'strong'] as const satisfies readonly Grade[];
