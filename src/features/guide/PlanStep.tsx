import { byArea, type PlanStep as Step } from '../../domain/plan';
import type { RedFlag } from '../../domain/schema';
import { useI18n } from '../../i18n/i18n';
import { CheckIcon } from '../../ui/icons';
import { minutes, regionName } from '../../ui/names';
import { EvidenceMark } from '../../ui/EvidenceMark';
import { StepMark } from '../../ui/StepMark';
import { WarningList } from './SafetyStep';

/** Areas where new pain can come from the heart or the belly: never advise waiting there. */
const DOCTOR_SOON = new Set(['chest', 'abdomen']);

interface Props {
  regionId: string;
  plan: readonly Step[];
  flags: readonly RedFlag[];
  onOpen: (muscleId: string) => void;
  onStop: (id: string) => void;
}

export function PlanStep({ regionId, plan, flags, onOpen, onStop }: Props) {
  const { t } = useI18n();
  if (!plan.length) {
    return (
      <>
        <h1 tabIndex={-1} data-heading>{t('plan.none.title')}</h1>
        <p>{DOCTOR_SOON.has(regionId) ? t('plan.none.soon') : t('plan.none.body')}</p>
      </>
    );
  }
  return (
    <>
      <h1 tabIndex={-1} data-heading>{t('plan.title')}</h1>
      <p className="lead">{t(`guide.${regionId}.summary`)}</p>

      <details className="notice">
        <summary><CheckIcon /><span>{t('safety.cleared')}</span> <b>{t('safety.open')}</b></summary>
        <WarningList flags={flags} onStop={onStop} />
      </details>

      <ol className="plan">
        {byArea(plan).map((methods) => {
          const { number, regionId: area, role } = methods[0]!;
          return (
            <li key={area} data-role={role} data-first={number === 1} data-area={area}>
              <h2><StepMark number={number} role={role} /><span>{regionName(t, area)}<small>{t(role === 'local' ? 'role.pain' : 'role.connected')}</small></span></h2>
              <ul>
                {methods.map(({ target, technique }) => (
                  <li key={target.muscleId}>
                    <button type="button" onClick={() => onOpen(target.muscleId)} data-muscle={target.muscleId}>
                      <strong>{t(`technique.${technique.id}.name`)}</strong>
                      <span className="plan-why">{t(`guide.${regionId}.target.${target.muscleId}.why`)}</span>
                      <span className="plan-how"><b>{t(target === plan[0]!.target ? 'plan.start' : 'plan.open')}</b> <span>{[t(`kind.${technique.kind}`), minutes(t, technique)].join(t('list.join'))}</span> <EvidenceMark grade={target.grade} /></span>
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ol>
    </>
  );
}
