import type { Source } from '../../domain/schema';
import { useI18n } from '../../i18n/i18n';

/** Study titles stay in their original language; what kind of study it is, is said in plain words. */
export function SourceList({ ids, sources }: { ids: readonly string[]; sources: ReadonlyMap<string, Source> }) {
  const { t } = useI18n();
  return (
    <ul className="sources">
      {ids.flatMap((id) => sources.get(id) ?? []).map((s) => (
        <li key={s.id}>
          <a href={s.url} target="_blank" rel="noopener noreferrer" lang={s.type === 'thesis' ? undefined : 'en'}>{s.title}</a>
          <span>{[t(`source.${s.type}`), s.year].join(t('list.join'))}</span>
          <span lang="en">{[s.authors.replace(/\.$/, ''), s.venue].filter(Boolean).join('. ')}</span>
        </li>
      ))}
    </ul>
  );
}
