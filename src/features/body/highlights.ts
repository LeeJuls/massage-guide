import type { Pick, Screen } from '../../app/state';
import type { PlanStep, Side } from '../../domain/plan';
import type { Muscle, Region } from '../../domain/schema';
import type { Highlight } from '../../engine/viewer';

/** The muscles that stand for a whole area: the ones nearest the skin. Deeper ones would force the body open. */
export function areaMuscles(all: readonly Muscle[], regionId: string): Muscle[] {
  const here = all.filter((m) => m.regionId === regionId);
  const top = Math.min(...here.map((m) => m.layer));
  return here.filter((m) => m.layer === top);
}

/** What is coloured on the body, and why. Targets are only shown once guidance may be shown. */
export function highlightsFor(pick: Pick | null, screen: Screen, plan: readonly PlanStep[], muscles: readonly Muscle[], view: (muscleId: string | null) => Region['view']): Highlight[] {
  if (!pick) return [];
  const { side } = pick;
  const steps = screen === 'plan' || screen === 'method' ? plan : [];
  const planned = new Set(steps.map((s) => s.target.muscleId));
  const pain: Highlight[] = pick.part
    ? [{ ...pick.part, side, role: 'pain', view: view(pick.part.kind === 'muscle' ? pick.part.id : null) }]
    : areaMuscles(muscles, pick.regionId).filter((m) => !planned.has(m.id)).map((m) => ({ kind: 'muscle', id: m.id, side, role: 'pain', view: view(m.id) }));
  return [...pain, ...steps.map((s): Highlight => ({ kind: 'muscle', id: s.target.muscleId, side, role: s.target.role, view: view(s.target.muscleId) }))];
}

/** Which side the screen shows first when both sides hurt. */
export const nearSide = (side: Side): 'L' | 'R' => (side === 'R' ? 'R' : 'L');
