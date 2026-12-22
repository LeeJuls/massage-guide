import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/i18n';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Counts one set at a time and waits between sets. Time is measured, not counted, so a slow tab does not stretch it. */
export function Timer({ seconds, sets }: { seconds: number; sets: number }) {
  const { t } = useI18n();
  const [set, setSet] = useState(1);
  const [left, setLeft] = useState(seconds * 1000);
  const [running, setRunning] = useState(false);
  const leftRef = useRef(left);
  leftRef.current = left;

  useEffect(() => {
    if (!running) return;
    const end = performance.now() + leftRef.current;
    const id = setInterval(() => {
      const rest = Math.max(0, end - performance.now());
      setLeft(rest);
      if (rest === 0) setRunning(false);
    }, 200);
    return () => clearInterval(id);
  }, [running]);

  const over = left === 0;
  const last = over && set >= sets;
  const reset = () => { setRunning(false); setSet(1); setLeft(seconds * 1000); };
  const main = () => {
    if (last) { reset(); return; }
    if (over) { setSet(set + 1); setLeft(seconds * 1000); leftRef.current = seconds * 1000; setRunning(true); return; }
    setRunning(!running);
  };
  const fresh = left === seconds * 1000;

  return (
    <section className="timer" aria-label={t('timer.label')} data-running={running}>
      <div className="timer-face">
        <span className="timer-time" role="timer">{clock(Math.ceil(left / 1000))}</span>
        {sets > 1 && <span>{t('timer.set', { number: set, total: sets })}</span>}
      </div>
      <div className="timer-bar" aria-hidden="true"><i style={{ transform: `scaleX(${1 - left / (seconds * 1000)})` }} /></div>
      <div className="row">
        {!last && <button type="button" className="primary" onClick={main}>{t(over ? 'timer.next' : running ? 'timer.pause' : fresh ? 'timer.start' : 'timer.resume')}</button>}
        {(!fresh || set > 1) && <button type="button" className={last ? 'primary' : 'quiet'} onClick={reset}>{t('timer.reset')}</button>}
      </div>
      <p role="status" className="timer-status">{last ? t('timer.done') : over ? t('timer.setDone', { number: set }) : ''}</p>
    </section>
  );
}
