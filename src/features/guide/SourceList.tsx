import type { Source } from '../../domain/schema';
import { useI18n } from '../../i18n/i18n';

/** Study titles stay in their original language; what kind of study it is, is said in plain words. */
export function SourceList({ ids, sources }: { ids: readonly string[]; sources: ReadonlyMap<string, Source> }) {
  const { t } = useI18n();
  return (
    <ul className="sources">
      {ids.flatMap((id) => sources.get(id) ?? []).map((s) => (
        <li key={s.id}>
          <a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a>
          <span>{t(`source.${s.type}`)}, {s.year}. {s.authors}. {s.venue}</span>
        </li>
      ))}
    </ul>
  );
}
