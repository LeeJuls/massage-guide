import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { byBody, demoFor, loadContent, routines, type Content } from '../domain/content';
import { buildPlan, matchVideos, warningSigns, withholdsVideos } from '../domain/plan';
import { turnsOf } from '../domain/routine';
import type { Lang } from '../domain/schema';
import { Credits } from '../features/about/Credits';
import { BodyStage, type BodyStatus } from '../features/body/BodyStage';
import { MethodStep } from '../features/guide/MethodStep';
import { PainStep } from '../features/guide/PainStep';
import { PickStep } from '../features/guide/PickStep';
import { PlanStep } from '../features/guide/PlanStep';
import { RoutineEnd, RoutineOverview, RoutineTurn } from '../features/guide/RoutineStep';
import { SafetyStep, StopStep } from '../features/guide/SafetyStep';
import { VideoPanel } from '../features/video/VideoPanel';
import { LANGUAGES, nativeName, useI18n } from '../i18n/i18n';
import { HomeIcon } from '../ui/icons';
import { muscleName, partName, regionName } from '../ui/names';
import { Segmented } from '../ui/Segmented';
import { initial, reduce, screenOf } from './state';
import { useDemo } from './useDemo';

export function App() {
  const { t, lang, setLang } = useI18n();
  const [state, dispatch] = useReducer(reduce, initial);
  const [content, setContent] = useState<Content | null>(null);
  const [contentFailed, setContentFailed] = useState(false);
  const [body, setBody] = useState<BodyStatus['kind']>('loading');
  const [credits, setCredits] = useState(false);
  const [tall, setTall] = useState(false);
  const [fresh, setFresh] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const guideBox = useRef<HTMLElement>(null);

  useEffect(() => { loadContent().then(setContent, () => setContentFailed(true)); }, []);

  const { pick, pain } = state;
  const guide = pick ? content?.guides.get(pick.regionId) : undefined;
  const screen = screenOf(state, guide);
  const plan = useMemo(() => (guide && pain && content ? buildPlan(guide, pain, content.techniques) : []), [guide, pain, content]);
  const flags = useMemo(() => (guide && content ? warningSigns(guide, content.redFlags) : []), [guide, content]);
  const step = plan.find((s) => s.target.muscleId === state.muscleId);
  const [routine] = routines;
  const turns = useMemo(() => (routine && content ? turnsOf(routine, content.techniques) : []), [routine, content]);
  const at = state.routine?.at;
  const turn = typeof at === 'number' ? turns[at] : undefined;
  const paused = state.routine?.paused ?? false;
  const demo = useDemo(
    !content ? null : turn ? demoFor(content, turn.technique.id, '') : screen === 'method' && step ? demoFor(content, step.technique.id, step.target.muscleId) : null,
    turn ? `turn/${at}` : `${step?.technique.id}/${step?.target.muscleId}/${pick?.side}`, paused,
  );
  // What the plan needs beyond the body: the file with the hands, or the joints of the body.
  const shows = useMemo(() => {
    const all = content ? plan.flatMap((s) => demoFor(content, s.technique.id, s.target.muscleId) ?? []) : [];
    return { hands: all.some((d) => !byBody(d)), joints: all.some(byBody) };
  }, [content, plan]);
  const flag = state.redFlagId ? content?.redFlags.get(state.redFlagId) : undefined;
  const guiding = (screen === 'plan' || screen === 'method') && plan.length > 0;
  const withholdVideos = pain !== null && withholdsVideos(pain);
  const videos = useMemo(
    () => (guiding && !withholdVideos && content && pick ? matchVideos(content.videos, { lang, regionId: pick.regionId, muscleId: step?.target.muscleId, planMuscleIds: plan.map((s) => s.target.muscleId), localMuscleIds: plan.filter((s) => s.target.role === 'local').map((s) => s.target.muscleId) }) : []),
    [guiding, withholdVideos, content, pick, lang, step, plan],
  );

  // A new screen starts at its heading, for the eye and for screen readers. The first screen does not steal focus.
  const place = `${screen}/${state.muscleId ?? at ?? ''}`;
  const lastPlace = useRef(place);
  useEffect(() => {
    if (lastPlace.current === place) return;
    lastPlace.current = place;
    for (const el of [panel.current, guideBox.current]) el?.scrollTo(0, 0);
    guideBox.current?.querySelector<HTMLElement>('[data-heading]')?.focus({ preventScroll: true });
  }, [place]);

  /** Back to the very first screen, with the body standing as it did there. */
  const goHome = () => { dispatch({ type: 'restart' }); setTall(false); setFresh((n) => n + 1); };
  const goTo = (next: number) => dispatch({ type: 'routine', at: next >= turns.length ? 'done' : Math.max(0, next) });
  const unready = contentFailed ? (
    <><h1 tabIndex={-1} data-heading>{t('app.contentFailed')}</h1><button type="button" className="primary" onClick={() => location.reload()}>{t('app.reload')}</button></>
  ) : content ? null : <p role="status">{t('app.loading')}</p>;

  const onStatus = useCallback((s: BodyStatus['kind']) => setBody(s), []);

  return (
    <div className="app" data-screen={screen} data-tall={tall}>
      <header className="top">
        {screen !== 'pick' && <button type="button" className="home" onClick={goHome}><HomeIcon />{t('app.home')}</button>}
        <p className="brand">{t('app.name')}</p>
        <button type="button" className="text-button" onClick={() => setCredits(true)}>{t('app.credits')}</button>
        <Segmented<Lang> label={t('app.language')} value={lang} onChange={setLang} options={LANGUAGES.map((l) => ({ value: l, label: nativeName(l), lang: l }))} />
      </header>

      <main className="layout" data-video={guiding}>
        <BodyStage
          screen={screen} pick={pick} plan={plan} muscleId={state.muscleId} turn={turn} fresh={fresh} demo={demo} shows={shows} onStatus={onStatus}
          onPick={(p) => dispatch({ type: 'pick', pick: p })} onOpen={(muscleId) => dispatch({ type: 'open', muscleId })}
        />
        <div className="panel" ref={panel}>
          <button type="button" className="sheet-handle" aria-expanded={tall} onClick={() => setTall(!tall)}><i aria-hidden="true" /><span>{t(tall ? 'sheet.shrink' : 'sheet.grow')}</span></button>
          <section className="guide" aria-label={t('app.guide')} ref={guideBox}>
            {pick && (
              <ul className="trail" aria-label={t('trail.label')}>
                <li>
                  <span>{[regionName(t, pick.regionId), ...(pain ? [t(`trail.side.${pick.side}`)] : [])].join(t('list.join'))}{pick.part && <small>{partName(t, pick.part)}</small>}</span>
                  <button type="button" className="text-button" aria-label={`${t('trail.change')}: ${regionName(t, pick.regionId)}`} onClick={() => dispatch({ type: 'restart' })}>{t('trail.change')}</button>
                </li>
                {pain && (
                  <li>
                    <span>{t(`pain.${pain}`)}</span>
                    <button type="button" className="text-button" aria-label={`${t('trail.change')}: ${t(`pain.${pain}`)}`} onClick={() => dispatch({ type: 'changePain' })}>{t('trail.change')}</button>
                  </li>
                )}
              </ul>
            )}
            <div className="guide-body" key={place}>
              {screen === 'pick' && <PickStep hasBody={body !== 'failed'} onPick={(p) => dispatch({ type: 'pick', pick: p })} onRoutine={() => dispatch({ type: 'routine', at: 'list' })} />}
              {screen === 'pain' && pick && <PainStep pick={pick} onSide={(side) => dispatch({ type: 'side', side })} onPain={(p) => dispatch({ type: 'pain', pain: p })} />}
              {screen === 'missing' && (unready ?? <><h1 tabIndex={-1} data-heading>{t('plan.missing.title')}</h1><p>{t('plan.missing.body')}</p></>)}
              {screen === 'routine' && routine && (unready ?? <RoutineOverview routine={routine} turns={turns} content={content!} onStart={goTo} />)}
              {turn && typeof at === 'number' && (
                <RoutineTurn
                  turn={turn} at={at} total={routine!.moves.length} next={turns[at + 1]} demo={demo} paused={paused}
                  onPause={(p) => dispatch({ type: 'pause', paused: p })} onGo={goTo} onList={() => dispatch({ type: 'routine', at: 'list' })}
                />
              )}
              {screen === 'finish' && routine && <RoutineEnd routine={routine} onAgain={() => goTo(0)} onHome={goHome} />}
              {screen === 'safety' && <SafetyStep flags={flags} onStop={(redFlagId) => dispatch({ type: 'stop', redFlagId })} onClear={() => dispatch({ type: 'clear' })} />}
              {screen === 'stop' && flag && <StopStep flag={flag} onUndo={() => dispatch({ type: 'undoStop' })} onRestart={() => dispatch({ type: 'restart' })} />}
              {screen === 'plan' && pick && (
                <PlanStep
                  regionId={pick.regionId} plan={plan} flags={flags}
                  onOpen={(muscleId) => dispatch({ type: 'open', muscleId })} onStop={(redFlagId) => dispatch({ type: 'stop', redFlagId })}
                />
              )}
              {screen === 'method' && pick && step && content && (
                <MethodStep regionId={pick.regionId} plan={plan} step={step} content={content} demo={demo} onOpen={(muscleId) => dispatch({ type: 'open', muscleId })} onClose={() => dispatch({ type: 'close' })} />
              )}
            </div>
          </section>
          {guiding && pick && (
            <aside className="video" aria-label={t('app.videos')}>
              <VideoPanel key={place} withheld={withholdVideos} videos={videos} about={step ? muscleName(t, step.target.muscleId) : regionName(t, pick.regionId)} />
            </aside>
          )}
        </div>
      </main>
      <footer className="disclaimer">{t('app.disclaimer')}</footer>
      {credits && <Credits content={content} onClose={() => setCredits(false)} />}
    </div>
  );
}
