import { useDeferredValue, useMemo, useState } from 'react';
import type { Pick } from '../../app/state';
import { boneById, muscles, regions } from '../../domain/content';
import { search, type SearchItem } from '../../domain/search';
import { useI18n } from '../../i18n/i18n';
import { CloseIcon, SearchIcon } from '../../ui/icons';
import { boneName, muscleName, musclePlain, regionName } from '../../ui/names';

const GROUPS = [...new Set(regions.map((r) => r.group))];

export function PickStep({ hasBody, onPick }: { hasBody: boolean; onPick: (pick: Pick) => void }) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const shown = useDeferredValue(query);
  const items = useMemo<SearchItem[]>(() => [
    ...regions.map((r) => ({ kind: 'region' as const, id: r.id, regionId: r.id, label: regionName(t, r.id), detail: t(`group.${r.group}`) })),
    ...muscles.map((m) => ({ kind: 'muscle' as const, id: m.id, regionId: m.regionId, label: muscleName(t, m.id), detail: `${musclePlain(t, m.id)} ${regionName(t, m.regionId)}` })),
    ...[...boneById].map(([id, b]) => ({ kind: 'bone' as const, id, regionId: b.regionId, label: boneName(t, id), detail: regionName(t, b.regionId) })),
  ], [t]);
  const found = search(items, shown);
  const choose = (i: SearchItem) => onPick({ regionId: i.regionId, side: 'C', ...(i.kind !== 'region' && { part: { kind: i.kind, id: i.id } }) });
  const touch = matchMedia('(pointer: coarse)').matches;

  return (
    <>
      <h1 tabIndex={-1} data-heading>{t('pick.title')}</h1>
      <p className="lead">{t(!hasBody ? 'pick.leadList' : touch ? 'pick.leadTouch' : 'pick.lead')}</p>
      <div className="search">
        <SearchIcon />
        <input
          id="search" type="text" inputMode="search" enterKeyHint="search" autoComplete="off" spellCheck={false}
          aria-label={t('pick.search')} placeholder={t('pick.search')} value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); if (e.key === 'Enter') { const [best] = search(items, query, 1); if (best) choose(best); } }}
        />
        {query && <button type="button" className="icon-button" aria-label={t('pick.clear')} onClick={() => setQuery('')}><CloseIcon /></button>}
      </div>
      <p className="sr-only" role="status">{shown.trim() ? t('pick.results', { count: found.length }) : ''}</p>

      {shown.trim() ? (
        found.length ? (
          <ul className="results">
            {found.map((i) => (
              <li key={`${i.kind}:${i.id}`}>
                <button type="button" onClick={() => choose(i)}>
                  <span className="result-name">{i.label}</span>
                  <span className="result-detail">
                    {i.kind === 'muscle' ? musclePlain(t, i.id) : i.kind === 'bone' ? t('pick.partOf', { region: regionName(t, i.regionId) }) : t('pick.kind.region')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="empty">{t('pick.none', { query: shown.trim() })}</p>
      ) : (
        <nav className="areas" aria-label={t('pick.list')}>
          {GROUPS.map((g) => (
            <section key={g}>
              <h2>{t(`group.${g}`)}</h2>
              <ul>
                {regions.filter((r) => r.group === g).map((r) => (
                  <li key={r.id}><button type="button" onClick={() => onPick({ regionId: r.id, side: 'C' })}>{regionName(t, r.id)}</button></li>
                ))}
              </ul>
            </section>
          ))}
        </nav>
      )}
    </>
  );
}
