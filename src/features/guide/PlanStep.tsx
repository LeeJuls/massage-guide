import { muscleById } from '../../domain/content';
import type { PlanStep as Step } from '../../domain/plan';
import type { RedFlag } from '../../domain/schema';
import { useI18n } from '../../i18n/i18n';
import { CheckIcon } from '../../ui/icons';
import { minutes, muscleName, musclePlain, regionName } from '../../ui/names';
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
        {plan.map(({ number, target, technique }) => (
          <li key={target.muscleId} data-role={target.role} data-first={number === 1}>
            <button type="button" onClick={() => onOpen(target.muscleId)} data-muscle={target.muscleId}>
              <StepMark number={number} role={target.role} />
              <span className="plan-text">
                <strong>{regionName(t, muscleById.get(target.muscleId)?.regionId ?? regionId)}</strong>
                <span className="plan-role">{t(`role.${target.role}`)}</span>
                <span className="plan-muscle">{musclePlain(t, target.muscleId)}<span className="term">{muscleName(t, target.muscleId)}</span></span>
                <span className="plan-why">{t(`guide.${regionId}.target.${target.muscleId}.why`)}</span>
                <span className="plan-how"><b>{t(number === 1 ? 'plan.start' : 'plan.open')}</b> <span>{[t(`kind.${technique.kind}`), minutes(t, technique)].join(t('list.join'))}</span> <EvidenceMark grade={target.grade} /></span>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}
