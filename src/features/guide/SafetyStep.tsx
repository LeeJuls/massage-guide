import type { RedFlag } from '../../domain/schema';
import { useI18n } from '../../i18n/i18n';
import { WarnIcon } from '../../ui/icons';

/** The warning signs as plain choices. One click on any of them replaces the guidance. */
export function WarningList({ flags, onStop, onClear }: { flags: readonly RedFlag[]; onStop: (id: string) => void; onClear: () => void }) {
  const { t } = useI18n();
  return (
    <>
      <p>{t('safety.lead')}</p>
      <ul className="flags">
        {flags.map((f) => <li key={f.id}><button type="button" onClick={() => onStop(f.id)}>{t(`redflag.${f.id}.text`)}</button></li>)}
      </ul>
      <button type="button" className="primary" onClick={onClear}>{t('safety.none')}</button>
    </>
  );
}

export function SafetyStep(props: { flags: readonly RedFlag[]; onStop: (id: string) => void; onClear: () => void }) {
  const { t } = useI18n();
  return (
    <>
      <h1 tabIndex={-1} data-heading>{t('safety.title')}</h1>
      <WarningList {...props} />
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
