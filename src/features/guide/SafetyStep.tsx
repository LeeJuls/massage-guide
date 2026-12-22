import { LEVELS } from '../../domain/plan';
import type { RedFlag } from '../../domain/schema';
import { useI18n } from '../../i18n/i18n';
import { WarnIcon } from '../../ui/icons';

/** The warning signs, one block per urgency, each headed by what to do. One click on any sign replaces the guidance. */
export function WarningList({ flags, onStop }: { flags: readonly RedFlag[]; onStop: (id: string) => void }) {
  const { t } = useI18n();
  return (
    <>
      <p>{t('safety.lead')}</p>
      {LEVELS.map((level) => {
        const here = flags.filter((f) => f.level === level);
        return here.length > 0 && (
          <section key={level} className={`flags flags-${level}`}>
            <h2>{t(`safety.${level}`)}</h2>
            <ul>{here.map((f) => <li key={f.id}><button type="button" onClick={() => onStop(f.id)}>{t(`redflag.${f.id}.text`)}</button></li>)}</ul>
          </section>
        );
      })}
    </>
  );
}

/** Asked once for every area, before any guidance and whatever the pain feels like. */
export function SafetyStep({ flags, onStop, onClear }: { flags: readonly RedFlag[]; onStop: (id: string) => void; onClear: () => void }) {
  const { t } = useI18n();
  return (
    <>
      <h1 tabIndex={-1} data-heading>{t('safety.title')}</h1>
      <WarningList flags={flags} onStop={onStop} />
      <button type="button" className="primary" onClick={onClear}>{t('safety.none')}</button>
    </>
  );
}

export function StopStep({ flag, onUndo, onRestart }: { flag: RedFlag; onUndo: () => void; onRestart: () => void }) {
  const { t } = useI18n();
  return (
    <div className={`stop stop-${flag.level}`} role="alert">
      <WarnIcon />
      <h1 tabIndex={-1} data-heading>{t(`stop.${flag.level}.title`)}</h1>
      <p className="stop-body">{t(`stop.${flag.level}.body`)}</p>
      <h2>{t('stop.because')}</h2>
      <p>{t(`redflag.${flag.id}.text`)}</p>
      <div className="row">
        <button type="button" className="quiet" onClick={onUndo}>{t('stop.undo')}</button>
        <button type="button" className="quiet" onClick={onRestart}>{t('trail.restart')}</button>
      </div>
    </div>
  );
}
