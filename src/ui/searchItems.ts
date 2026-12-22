import { boneById, muscles, regions } from '../domain/content';
import { aliasKey } from '../domain/ids';
import type { SearchItem } from '../domain/search';
import type { Translate } from '../i18n/core';
import { boneName, muscleName, musclePlain, regionName } from './names';

/** Everything a person can pick by typing, with the names shown and the other names people use for it. */
export function searchItems(t: Translate, has: (key: string) => boolean): SearchItem[] {
  const aliases = (kind: SearchItem['kind'], id: string) => {
    const key = aliasKey(kind, id);
    return has(key) ? t(key).split(',') : [];
  };
  return [
    ...regions.map((r) => ({ kind: 'region' as const, id: r.id, regionId: r.id, label: regionName(t, r.id), detail: t(`group.${r.group}`), aliases: aliases('region', r.id) })),
    ...muscles.map((m) => ({ kind: 'muscle' as const, id: m.id, regionId: m.regionId, label: muscleName(t, m.id), detail: `${musclePlain(t, m.id)} ${regionName(t, m.regionId)}`, aliases: aliases('muscle', m.id) })),
    ...[...boneById].map(([id, b]) => ({ kind: 'bone' as const, id, regionId: b.regionId, label: boneName(t, id), detail: regionName(t, b.regionId), aliases: aliases('bone', id) })),
  ];
}
