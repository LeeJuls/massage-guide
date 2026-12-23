import type { Pick, Screen } from '../../app/state';
import { boneById, regionById } from '../../domain/content';
import type { PlanStep, Side } from '../../domain/plan';
import type { Region } from '../../domain/schema';
import { viewDirection, type V3 } from '../../engine/framing';
import type { Highlight, SceneSpec } from '../../engine/viewer';

const ROW = ['atlas-c1', 'axis-c2', ...[3, 4, 5, 6, 7].map((n) => `vertebra-c${n}`), ...Array.from({ length: 12 }, (_, i) => `vertebra-t${i + 1}`), ...[1, 2, 3, 4, 5].map((n) => `vertebra-l${n}`)];
const vertebraeOf = (regionId: string) => ROW.filter((id) => boneById.get(id)?.regionId === regionId);

/** The few vertebrae that may show through the body: those of the painful area, and one above and below to fade out over. */
export function spineAround(regionId: string): { core: string[]; ends: string[] } | null {
  const core = vertebraeOf(regionId);
  if (!core.length) return null;
  return { core, ends: [ROW[ROW.indexOf(core[0]!) - 1], ROW[ROW.indexOf(core.at(-1)!) + 1]].filter((id) => id !== undefined) };
}

/** The whole areas that are coloured, and why. Targets are only shown once guidance may be shown. */
export function areasFor(pick: Pick | null, screen: Screen, plan: readonly PlanStep[]): SceneSpec['areas'] {
  if (!pick) return [];
  const { side } = pick;
  const pain = { id: pick.regionId, side, role: 'pain' as const };
  if (screen === 'method') return [{ ...pain, faint: true }];
  if (screen === 'plan') return [pain, ...[...new Set(plan.filter((s) => s.role === 'connected').map((s) => s.regionId))].map((id) => ({ id, side, role: 'connected' as const }))];
  // Who searched for one muscle by name sees that muscle.
  return pick.part?.kind === 'muscle' ? [] : [pain];
}

/** Single parts are only coloured where they are the point: one that was asked for by name or number, and the one a method works on. */
export function highlightsFor(pick: Pick | null, screen: Screen, open: PlanStep | undefined, view: (muscleId: string | null) => Region['view']): Highlight[] {
  if (!pick) return [];
  const { side, part } = pick;
  if (screen === 'method') return open ? [{ kind: 'muscle', id: open.target.muscleId, side, role: open.role === 'local' ? 'pain' : 'connected', view: view(open.target.muscleId) }] : [];
  return part && screen !== 'plan' ? [{ ...part, side, role: 'pain', view: view(part.kind === 'muscle' ? part.id : null) }] : [];
}

/** Which side the screen shows first when both sides hurt. */
export const nearSide = (side: Side): 'L' | 'R' => (side === 'R' ? 'R' : 'L');

const MIDLINE = new Set(['head', 'neck', 'torso']);
/** Where the mark of an area goes: its middle, on the touched face where there is one. Of two arms or legs, one is marked. */
export function markOf(regionId: string, side: Side, look?: V3): { side: Side; dir: V3 } {
  const region = regionById.get(regionId);
  const own = side === 'C' && !(region && MIDLINE.has(region.group) && region.view !== 'side') ? 'L' : side;
  return { side: own, dir: look ?? viewDirection(region?.view ?? 'front', own) };
}
