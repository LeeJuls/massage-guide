import type { Pick, Screen } from '../../app/state';
import { boneById } from '../../domain/content';
import type { PlanStep, Side } from '../../domain/plan';
import type { Muscle, Region } from '../../domain/schema';
import type { Highlight } from '../../engine/viewer';

/** The muscles that stand for a whole area: the ones nearest the skin. Deeper ones would force the body open. */
export function areaMuscles(all: readonly Muscle[], regionId: string): Muscle[] {
  const here = all.filter((m) => m.regionId === regionId);
  const top = Math.min(...here.map((m) => m.layer));
  return here.filter((m) => m.layer === top);
}

const ROW = ['atlas-c1', 'axis-c2', ...[3, 4, 5, 6, 7].map((n) => `vertebra-c${n}`), ...Array.from({ length: 12 }, (_, i) => `vertebra-t${i + 1}`), ...[1, 2, 3, 4, 5].map((n) => `vertebra-l${n}`)];
const vertebraeOf = (regionId: string) => ROW.filter((id) => boneById.get(id)?.regionId === regionId);

/**
 * Bones that mark an area which no muscle outlines. The back muscles run through several areas, and the knee is hardly muscle at all.
 * Empty for every other area: there the muscles themselves are the area.
 */
export const areaBones = (regionId: string): string[] => (regionId === 'knee' ? ['patella'] : vertebraeOf(regionId));

/** The few vertebrae that may show through the body: those of the painful area, and one above and below to fade out over. */
export function spineAround(regionId: string): { core: string[]; ends: string[] } | null {
  const core = vertebraeOf(regionId);
  if (!core.length) return null;
  return { core, ends: [ROW[ROW.indexOf(core[0]!) - 1], ROW[ROW.indexOf(core.at(-1)!) + 1]].filter((id) => id !== undefined) };
}

/** What is coloured on the body, and why. Targets are only shown once guidance may be shown. */
export function highlightsFor(pick: Pick | null, screen: Screen, plan: readonly PlanStep[], muscles: readonly Muscle[], view: (muscleId: string | null) => Region['view']): Highlight[] {
  if (!pick) return [];
  const { side } = pick;
  const steps = screen === 'plan' || screen === 'method' ? plan : [];
  const planned = new Set(steps.map((s) => s.target.muscleId));
  const pain: Highlight[] = pick.part
    ? [{ ...pick.part, side, role: 'pain', view: view(pick.part.kind === 'muscle' ? pick.part.id : null) }]
    : areaBones(pick.regionId).length ? []
    : areaMuscles(muscles, pick.regionId).filter((m) => !planned.has(m.id)).map((m) => ({ kind: 'muscle', id: m.id, side, role: 'pain', view: view(m.id) }));
  return [...pain, ...steps.map((s): Highlight => ({ kind: 'muscle', id: s.target.muscleId, side, role: s.target.role, view: view(s.target.muscleId) }))];
}

/** Which side the screen shows first when both sides hurt. */
export const nearSide = (side: Side): 'L' | 'R' => (side === 'R' ? 'R' : 'L');
