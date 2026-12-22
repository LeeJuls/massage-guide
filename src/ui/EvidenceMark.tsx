import { GRADES_BY_STRENGTH } from '../domain/plan';
import type { Grade } from '../domain/schema';
import { useI18n } from '../i18n/i18n';

/** Four bars and a short label. The bars repeat the label for the eye, so only the label is read aloud. */
export function EvidenceMark({ grade }: { grade: Grade }) {
  const { t } = useI18n();
  const level = GRADES_BY_STRENGTH.indexOf(grade) + 1;
  return (
    <span className="evidence-mark" data-grade={grade}>
      <span className="evidence-bars" aria-hidden="true">{GRADES_BY_STRENGTH.map((g, i) => <i key={g} data-on={i < level} />)}</span>
      <span>{t(`grade.${grade}.label`)}</span>
    </span>
  );
}
