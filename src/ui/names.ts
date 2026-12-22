import type { Translate } from '../i18n/core';
import type { Technique } from '../domain/schema';
import { totalSeconds } from '../domain/plan';

/** Descriptions are written as phrases; as a sentence of their own they start with a capital. */
export const capital = (s: string): string => s.charAt(0).toLocaleUpperCase() + s.slice(1);

export const regionName = (t: Translate, id: string): string => t(`region.${id}.name`);
export const muscleName = (t: Translate, id: string): string => t(`muscle.${id}.name`);
export const musclePlain = (t: Translate, id: string): string => capital(t(`muscle.${id}.plain`));

/** Bones carry anatomical mesh names; `vertebra-l3`, `atlas-c1` and `axis-c2` share three numbered strings. */
export function boneName(t: Translate, id: string): string {
  const v = /-([ctl])(\d+)$/.exec(id);
  if (v) return t({ c: 'bone.neck', t: 'bone.chest', l: 'bone.lumbar' }[v[1] as 'c' | 't' | 'l'], { number: v[2]! });
  return t(`bone.${id}`);
}

export const partName = (t: Translate, part: { kind: 'muscle' | 'bone'; id: string }): string =>
  part.kind === 'muscle' ? muscleName(t, part.id) : boneName(t, part.id);

export const minutes = (t: Translate, tech: Technique): string =>
  t('plan.minutes', { count: Math.max(1, Math.round(totalSeconds(tech) / 60)) });
