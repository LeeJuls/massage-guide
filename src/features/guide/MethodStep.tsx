import type { Content } from '../../domain/content';
import { muscleById } from '../../domain/content';
import type { PlanStep as Step } from '../../domain/plan';
import { GRADES_BY_STRENGTH } from '../../domain/plan';
import type { Grade, Technique } from '../../domain/schema';
import { useI18n } from '../../i18n/i18n';
import { BackIcon, NextIcon } from '../../ui/icons';
import { muscleName, musclePlain, regionName } from '../../ui/names';
import { StepMark } from '../../ui/StepMark';
import { SourceList } from './SourceList';
import { Timer } from './Timer';

interface Props { regionId: string; plan: readonly Step[]; step: Step; content: Content; onOpen: (muscleId: string) => void; onClose: () => void }

export function MethodStep({ regionId, plan, step, content, onOpen, onClose }: Props) {
  const { t } = useI18n();
  const { target, technique: tech, number } = step;
  const key = (field: string) => t(`technique.${tech.id}.${field}`);
  const next = plan[number];
  const previous = plan[number - 2];
  const methodSources = tech.sourceIds.filter((id) => !target.sourceIds.includes(id));

  return (
    <article className="method">
      <button type="button" className="back" onClick={onClose}><BackIcon />{t('method.back')}</button>
      <header>
        <StepMark number={number} role={target.role} />
        <div>
          <h1 tabIndex={-1} data-heading>{regionName(t, muscleById.get(target.muscleId)?.regionId ?? regionId)}</h1>
          <p>{musclePlain(t, target.muscleId)}<span className="term">{muscleName(t, target.muscleId)}</span></p>
        </div>
      </header>

      <h2 className="method-name">{key('name')}</h2>
      <dl className="facts">
        <div><dt>{t('method.tool')}</dt><dd>{t(`tool.${tech.tool}`)}</dd></div>
        <div><dt>{t('method.posture')}</dt><dd>{t(`posture.${tech.posture}`)}</dd></div>
        <div><dt>{t('method.often')}</dt><dd>{t('method.oftenValue', { count: tech.timesPerDay })}</dd></div>
      </dl>

      {tech.cautionIds.length > 0 && (
        <section className="ask-first">
          <h2>{t('method.cautions')}</h2>
          <ul className="cautions">{tech.cautionIds.map((id) => <li key={id}>{t(`caution.${id}.text`)}</li>)}</ul>
        </section>
      )}

      <h2>{t('method.steps')}</h2>
      <p>{key('setup')}</p>
      <ol className="steps">
        {Array.from({ length: tech.stepCount }, (_, i) => <li key={i}>{key(`step.${i + 1}`)}</li>)}
      </ol>

      <Timer key={tech.id + target.muscleId} seconds={tech.durationSec} sets={tech.sets} />
      <Pressure range={tech.pressure} kind={tech.kind} />

      <h2>{t('method.feel')}</h2>
      <p>{key('feel')}</p>
      <h2>{t('method.avoid')}</h2>
      <p>{key('avoid')}</p>
      <p className="stop-line">{t('method.stop')}</p>

      <section className="why">
        <h2>{t('why.title')}</h2>
        <p>{t(`guide.${regionId}.target.${target.muscleId}.why`)} {t(`mechanism.${target.mechanism}`)}</p>
        <Evidence grade={target.grade} />
        {target.sourceIds.length + methodSources.length > 0 && (
          <details className="studies">
            <summary>{t('why.studies', { count: target.sourceIds.length + methodSources.length })}</summary>
            {target.sourceIds.length > 0 && <><h3>{t('why.sources')}</h3><SourceList ids={target.sourceIds} sources={content.sources} /></>}
            {methodSources.length > 0 && <><h3>{t('why.methodSources')}</h3><SourceList ids={methodSources} sources={content.sources} /></>}
          </details>
        )}
      </section>

      <nav className="row method-nav" aria-label={t('method.position', { number, total: plan.length })}>
        {previous && <button type="button" className="quiet" onClick={() => onOpen(previous.target.muscleId)}><BackIcon />{t('method.previous')}</button>}
        {next
          ? <button type="button" className="primary" onClick={() => onOpen(next.target.muscleId)}>{t('method.next')}<NextIcon /></button>
          : <button type="button" className="primary" onClick={onClose}>{t('method.done')}</button>}
      </nav>
    </article>
  );
}

function Pressure({ range: [from, to], kind }: { range: readonly [number, number]; kind: Technique['kind'] }) {
  const { t } = useI18n();
  // Nothing is pressed, so there is nothing to rate.
  if (to === 0) return <p className="pressure-value">{kind === 'massage' ? t('method.pressureNone') : t('method.pressurePull')}</p>;
  const value = from === to ? t('method.pressureOne', { to }) : t('method.pressureValue', { from, to });
  return (
    <section className="pressure">
      <h2>{t('method.pressure')}</h2>
      <p className="pressure-value">{value}</p>
      <ol aria-hidden="true">{Array.from({ length: 11 }, (_, i) => <li key={i} data-on={i >= from && i <= to}>{i}</li>)}</ol>
      <p className="small">{t('method.pressureHint')}</p>
    </section>
  );
}

function Evidence({ grade }: { grade: Grade }) {
  const { t } = useI18n();
  const level = GRADES_BY_STRENGTH.indexOf(grade) + 1;
  return (
    <p className="evidence">
      <span className="evidence-bars" aria-hidden="true">{GRADES_BY_STRENGTH.map((g, i) => <i key={g} data-on={i < level} />)}</span>
      <span>{t(`grade.${grade}.text`)}</span>
    </p>
  );
}
