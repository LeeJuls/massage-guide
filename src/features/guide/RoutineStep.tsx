import { useEffect, useRef, useState } from 'react';
import type { DemoState } from '../../app/useDemo';
import type { Content } from '../../domain/content';
import { secondsOf, type Turn } from '../../domain/routine';
import type { Routine } from '../../domain/schema';
import { useI18n } from '../../i18n/i18n';
import { BackIcon, NextIcon, PauseIcon, PlayIcon } from '../../ui/icons';
import { EvidenceMark } from '../../ui/EvidenceMark';
import { SourceList } from './SourceList';

/** What it is, who asks a doctor first, the moves, and what is known about it. */
export function RoutineOverview({ routine, turns, content, onStart }: { routine: Routine; turns: readonly Turn[]; content: Content; onStart: (at: number) => void }) {
  const { t } = useI18n();
  const key = (field: string) => t(`routine.${routine.id}.${field}`);
  const own = [...new Set(turns.flatMap((turn) => turn.technique.sourceIds))].filter((id) => !routine.sourceIds.includes(id));
  return (
    <article className="method routine">
      <h1 tabIndex={-1} data-heading>{key('name')}</h1>
      <p className="lead">{t('routine.length', { count: routine.moves.length, minutes: Math.round(secondsOf(turns) / 60) })} {key('lead')}</p>
      <p>{t('routine.sore')}</p>
      <section className="ask-first">
        <h2>{t('method.cautions')}</h2>
        <ul className="cautions">{routine.cautionIds.map((id) => <li key={id}>{t(`caution.${id}.text`)}</li>)}</ul>
      </section>
      <button type="button" className="primary" onClick={() => onStart(0)}><PlayIcon />{t('routine.start')}</button>

      <h2>{t('routine.moves')}</h2>
      <ol className="moves">
        {routine.moves.map(({ techniqueId, sides }, i) => {
          const tech = content.techniques.get(techniqueId);
          return tech && (
            <li key={techniqueId}>
              <button type="button" onClick={() => onStart(turns.findIndex((turn) => turn.number === i + 1))}>
                <span className="move-number" aria-hidden="true">{i + 1}</span>
                <span className="plan-text">
                  <strong>{t(`technique.${techniqueId}.name`)}</strong>
                  <span className="plan-how">{t(sides ? 'routine.secondsEach' : 'routine.seconds', { count: tech.durationSec })}<EvidenceMark grade={tech.grade} /></span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <p>{key('often')}</p>

      <section className="why">
        <h2>{t('why.title')}</h2>
        <p>{key('why')}</p>
        <div className="evidence"><b><EvidenceMark grade={routine.grade} /></b><p>{t(`grade.${routine.grade}.text`)}</p></div>
        <details className="studies">
          <summary>{t('why.studies', { count: routine.sourceIds.length + own.length })}</summary>
          <h3>{t('why.sources')}</h3><SourceList ids={routine.sourceIds} sources={content.sources} />
          <h3>{t('why.methodSources')}</h3><SourceList ids={own} sources={content.sources} />
        </details>
      </section>
    </article>
  );
}

interface TurnProps {
  turn: Turn; at: number; total: number; next: Turn | undefined; demo: DemoState; paused: boolean;
  onPause: (paused: boolean) => void; onGo: (at: number) => void; onList: () => void;
}

/** One move on one side. It counts down to the start, then through the move, and hands over to the next by itself. */
export function RoutineTurn({ turn, at, total, next, demo, paused, onPause, onGo, onList }: TurnProps) {
  const { t } = useI18n();
  const { technique: tech, side, number, ready } = turn;
  const key = (field: string) => t(`technique.${tech.id}.${field}`);
  const whole = (ready + tech.durationSec) * 1000;
  const [left, setLeft] = useState(whole);
  const leftRef = useRef(left);
  leftRef.current = left;
  const go = useRef(onGo);
  go.current = onGo;

  // Time is measured, not counted, so a slow tab does not stretch it.
  useEffect(() => {
    if (paused) return;
    const end = performance.now() + leftRef.current;
    const id = setInterval(() => {
      const rest = Math.max(0, end - performance.now());
      setLeft(rest);
      if (rest === 0) { clearInterval(id); go.current(at + 1); }
    }, 200);
    return () => clearInterval(id);
  }, [paused, at]);

  // Nobody stretches in front of a page they cannot see.
  const pause = useRef(onPause);
  pause.current = onPause;
  useEffect(() => {
    const hide = () => { if (document.hidden) pause.current(true); };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, []);
  useAwake(!paused);

  const waiting = left > tech.durationSec * 1000;
  const shown = Math.ceil((waiting ? left - tech.durationSec * 1000 : left) / 1000);
  const clips = demo.demo?.clips ?? [];
  return (
    <article className="method turn">
      <header>
        <div>
          <p className="turn-place">{t('method.position', { number, total })}</p>
          <h1 tabIndex={-1} data-heading>{key('name')}{side !== 'C' && <span className="turn-side">{t(`routine.side.${side}`)}</span>}</h1>
        </div>
      </header>

      <section className="timer" aria-label={t('timer.label')} data-running={!paused} data-waiting={waiting}>
        <div className="timer-face">
          <span className="timer-time" role="timer">{shown}</span>
          <span role="status">{t(paused ? 'routine.paused' : waiting ? 'routine.ready' : 'routine.go')}</span>
        </div>
        <div className="timer-bar" aria-hidden="true"><i style={{ transform: `scaleX(${waiting ? 0 : 1 - left / (tech.durationSec * 1000)})` }} /></div>
        <div className="turn-controls">
          <button type="button" className="quiet" disabled={at === 0} aria-label={t('routine.previous')} title={t('routine.previous')} onClick={() => onGo(at - 1)}><BackIcon /></button>
          <button type="button" className="primary" onClick={() => onPause(!paused)}>{paused ? <PlayIcon /> : <PauseIcon />}{t(paused ? 'timer.resume' : 'timer.pause')}</button>
          <button type="button" className="quiet" aria-label={t('routine.next')} title={t('routine.next')} onClick={() => onGo(at + 1)}><NextIcon /></button>
        </div>
      </section>

      <p>{key('setup')}</p>
      <ol className="steps">
        {Array.from({ length: tech.stepCount }, (_, i) => <li key={i} data-now={clips[demo.index]?.steps.includes(i + 1) && clips.length > 1}>{key(`step.${i + 1}`)}</li>)}
      </ol>
      <h2>{t('method.feel')}</h2>
      <p>{key('feel')}</p>
      <h2>{t('method.avoid')}</h2>
      <p>{key('avoid')}</p>
      <p className="stop-line">{t('method.stop')}</p>
      <p className="small">{next ? t('routine.upNext', { name: t(`technique.${next.technique.id}.name`) + (next.side === 'C' ? '' : ` (${t(`routine.side.${next.side}`)})`) }) : t('routine.last')}</p>
      <button type="button" className="back" onClick={onList}><BackIcon />{t('routine.list')}</button>
    </article>
  );
}

export function RoutineEnd({ routine, onAgain, onHome }: { routine: Routine; onAgain: () => void; onHome: () => void }) {
  const { t } = useI18n();
  return (
    <>
      <h1 tabIndex={-1} data-heading>{t('routine.done')}</h1>
      <p>{t(`routine.${routine.id}.often`)}</p>
      <p>{t('routine.doneCare')}</p>
      <div className="row">
        <button type="button" className="primary" onClick={onHome}>{t('app.home')}</button>
        <button type="button" className="quiet" onClick={onAgain}>{t('routine.again')}</button>
      </div>
    </>
  );
}

/** Keeps the screen on while someone follows it from a step away. Browsers may refuse, and nothing depends on it. */
function useAwake(on: boolean): void {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let gone = false;
    let lock: WakeLockSentinel | undefined;
    navigator.wakeLock.request('screen').then((l) => { if (gone) void l.release(); else lock = l; }, () => {});
    return () => { gone = true; void lock?.release(); };
  }, [on]);
}
