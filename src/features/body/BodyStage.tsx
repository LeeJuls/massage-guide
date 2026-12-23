import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Pick, Screen } from '../../app/state';
import { still, type DemoState } from '../../app/useDemo';
import { muscleById, regionById } from '../../domain/content';
import { byArea, type PlanStep } from '../../domain/plan';
import type { Turn } from '../../domain/routine';
import { areaAt, placeAt, type Place, type Spot } from '../../domain/spot';
import { download } from '../../engine/download';
import type { Depth, Viewer } from '../../engine/viewer';
import { useI18n } from '../../i18n/i18n';
import { LayersIcon, MinusIcon, PauseIcon, PlayIcon, PlusIcon, WholeIcon } from '../../ui/icons';
import { partName, regionName } from '../../ui/names';
import { Segmented } from '../../ui/Segmented';
import { areasFor, highlightsFor, nearSide, spineAround } from './highlights';
import { Overlay, type OverlayHandle } from './Overlay';

export type BodyStatus = { kind: 'loading'; ratio: number } | { kind: 'ready' } | { kind: 'failed'; why: 'webgl' | 'model' };

interface Props {
  screen: Screen;
  pick: Pick | null;
  plan: readonly PlanStep[];
  muscleId: string | null;
  /** The standing stretch that runs now. */
  turn: Turn | undefined;
  /** Changes whenever the person asks for the very first view. */
  fresh: number;
  demo: DemoState;
  /** Whether any step of the plan shows hands at work, or the body itself. */
  shows: { hands: boolean; joints: boolean };
  onPick: (pick: Pick) => void;
  onOpen: (muscleId: string) => void;
  onStatus: (status: BodyStatus['kind']) => void;
}

const NONE: readonly PlanStep[] = [];
const samePlace = (a: Place | null, b: Place | null) => a?.regionId === b?.regionId && a?.side === b?.side && a?.part?.id === b?.part?.id;

export function BodyStage({ screen, pick, plan, muscleId, turn, fresh, demo, shows, onPick, onOpen, onStatus }: Props) {
  const { t } = useI18n();
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const overlay = useRef<OverlayHandle>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [status, setStatus] = useState<BodyStatus>({ kind: 'loading', ratio: 0 });
  const [attempt, setAttempt] = useState(0);
  const [depth, setDepth] = useState<Depth>(1);
  const [side, setSide] = useState<'L' | 'R'>('L');
  const [layers, setLayers] = useState(false);
  const [hover, setHover] = useState<Place | null>(null);
  const [other, setOther] = useState<Pick | null>(null);

  /** The arm is a second, small file: the body does not wait for it. */
  const [arm, setArm] = useState<'none' | 'loading' | 'ready' | 'failed'>('none');

  const guiding = screen === 'plan' || screen === 'method';
  const steps = guiding ? plan : NONE;

  // Handlers change with every render; the viewer is created once.
  const detail = useRef(false);
  detail.current = layers && !guiding && !turn;
  const pickRef = useRef<(spot: Spot) => void>(() => {});
  pickRef.current = (spot) => {
    const place = placeAt(spot, detail.current);
    if (!place || screen === 'turn') return;
    const next: Pick = { ...place, point: spot.point, ...(spot.look && { look: spot.look }) };
    if (!guiding) onPick(next);
    else {
      const step = steps.find((s) => s.regionId === place.regionId);
      if (step) onOpen(step.target.muscleId);
      // Never throw away a running plan because of one stray tap.
      setOther(step || place.regionId === pick?.regionId ? null : next);
    }
  };

  const followRef = useRef(demo.follow);
  followRef.current = demo.follow;

  useEffect(() => { onStatus(status.kind); }, [status.kind, onStatus]);

  useEffect(() => {
    let gone = false;
    let made: Viewer | null = null;
    const stop = new AbortController();
    setStatus({ kind: 'loading', ratio: 0 });
    // Starting WebGL can block for seconds in a cold browser, so the model travels meanwhile.
    const glb = download(`${import.meta.env.BASE_URL}models/body.glb`, __MODEL_BYTES__, (ratio) => { if (!gone) setStatus((s) => (s.kind === 'loading' ? { kind: 'loading', ratio } : s)); }, stop.signal);
    glb.catch(() => {}); // Reported below, where it is awaited.
    void (async () => {
      try {
        const { Viewer: Ctor } = await import('../../engine/viewer');
        if (gone) return;
        try {
          made = new Ctor(host.current!, canvas.current!, {
            hover: (spot, at) => {
              const place = spot && placeAt(spot, detail.current);
              setHover((old) => (samePlace(old, place) ? old : place));
              if (tip.current) tip.current.style.transform = `translate(${at.x}px, ${at.y}px)`;
              return place && { area: place.regionId, side: place.side, muscle: place.part?.kind === 'muscle' ? place.part.id : undefined };
            },
            pick: (spot) => pickRef.current(spot),
            area: areaAt,
            frame: () => overlay.current?.layout(),
            clip: (index) => followRef.current(index),
            lost: () => setStatus({ kind: 'failed', why: 'webgl' }),
          });
        } catch { setStatus({ kind: 'failed', why: 'webgl' }); return; }
        await made.load(await glb);
        if (gone) return;
        setViewer(made);
        setStatus({ kind: 'ready' });
      } catch (e) {
        if (gone) return;
        console.error(e);
        setStatus({ kind: 'failed', why: 'model' });
      }
    })();
    return () => { gone = true; stop.abort(); made?.dispose(); setViewer(null); };
  }, [attempt]);

  useEffect(() => {
    if (!viewer) return;
    const refresh = () => viewer.refreshPalette();
    const media = matchMedia('(prefers-color-scheme: dark)');
    const root = new MutationObserver(refresh);
    media.addEventListener('change', refresh);
    root.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => { media.removeEventListener('change', refresh); root.disconnect(); };
  }, [viewer]);

  const region = pick?.regionId;
  const viewOf = useCallback((id: string | null) => regionById.get((id && muscleById.get(id)?.regionId) || region || '')?.view ?? 'front', [region]);
  const open = plan.find((s) => s.target.muscleId === muscleId);
  const highlights = useMemo(() => highlightsFor(pick, screen, open, viewOf), [pick, screen, open, viewOf]);
  const areas = useMemo(
    () => (turn ? [...new Set(turn.technique.muscleIds.map((id) => muscleById.get(id)!.regionId))].map((id) => ({ id, side: turn.side, role: 'connected' as const })) : areasFor(pick, screen, plan)),
    [turn, pick, screen, plan],
  );

  useEffect(() => {
    viewer?.setScene({ depth, mode: guiding || turn ? 'explain' : 'explore', spine: region ? spineAround(region) : null, areas, highlights, focus: screen === 'method' && muscleId && pick ? { id: muscleId, side: pick.side, view: viewOf(muscleId) } : null });
  }, [viewer, depth, guiding, turn, region, areas, highlights, screen, muscleId, pick, viewOf]);

  // Fetched while the plan is read, so that it is there when a method opens.
  const armWanted = guiding && shows.hands && viewer !== null;
  useEffect(() => {
    if (!armWanted) return;
    const stop = new AbortController();
    setArm('loading');
    download(`${import.meta.env.BASE_URL}models/hand.glb`, 0, () => {}, stop.signal).then((glb) => viewer.loadArm(glb)).then(
      () => { if (!stop.signal.aborted) setArm('ready'); },
      (e: unknown) => { if (stop.signal.aborted) return; console.error(e); setArm('failed'); },
    );
    return () => stop.abort();
  }, [armWanted, viewer]);

  // So are the joints of the body.
  const jointsWanted = (guiding && shows.joints) || screen === 'routine' || screen === 'turn';
  useEffect(() => { if (jointsWanted) viewer?.prepareMotion(); }, [viewer, jointsWanted]);

  const { demo: shown, index, held, playing } = demo;
  const shownSide = turn?.side ?? pick?.side ?? 'C';
  useEffect(() => { viewer?.setDemo(shown, shownSide); }, [viewer, shown, shownSide]);
  useEffect(() => { viewer?.showClip(index, held); }, [viewer, shown, index, held]);
  useEffect(() => { viewer?.playDemo(playing && shown !== null); }, [viewer, playing, shown]);

  useEffect(() => { setDepth(1); setLayers(false); }, [fresh]);

  // The camera moves when the question changes, never because of a language or theme switch.
  const pickSide = pick?.side;
  const partId = pick?.part?.id;
  const look = pick?.look;
  useEffect(() => {
    setOther(null);
    if (!viewer) return;
    const view = viewOf(null);
    if (turn && shown) { setSide(nearSide(turn.side)); viewer.frameDemo(shown.look, turn.side); return; }
    if (!region || !pickSide) { viewer.home(); return; }
    setSide(nearSide(pickSide));
    if (screen === 'method' && muscleId && shown) viewer.frameDemo(shown.look, pickSide);
    else if (screen === 'method' && muscleId) {
      viewer.framePart({ kind: 'muscle', id: muscleId, side: pickSide }, viewOf(muscleId));
    } else if (screen === 'plan') {
      viewer.framePlan(view, byArea(plan).map(([s]) => viewOf(s!.target.muscleId)), pickSide, 0.06, look);
    } else viewer.framePlan(view, [], pickSide, 0.14, look);
  }, [viewer, screen, region, pickSide, partId, look, muscleId, plan, viewOf, shown, turn, fresh]);

  const move = shown?.clips[index];
  const needsArm = move !== undefined && 'toward' in move;
  const failed = status.kind === 'failed';
  return (
    <section className="stage" aria-label={t('app.body')} data-status={status.kind}>
      <div className="stage-view" ref={host}>
        <canvas ref={canvas} key={attempt} tabIndex={status.kind === 'ready' ? 0 : -1} role="application" aria-label={t('body.canvas')} hidden={failed} />
        {viewer && pick && !failed && <Overlay ref={overlay} viewer={viewer} pick={pick} steps={steps} activeId={screen === 'method' ? muscleId : null} demo={shown !== null} onOpen={onOpen} />}
        <div className="tip" ref={tip} data-on={hover !== null && status.kind === 'ready'} aria-hidden="true">
          {hover && <div><strong>{regionName(t, hover.regionId)}</strong>{hover.part && <span>{partName(t, hover.part)}</span>}</div>}
        </div>
      </div>

      {status.kind === 'loading' && (
        <div className="stage-message">
          <progress max={1} value={status.ratio} aria-label={t('app.loading')} />
          <p>{status.ratio < 1 ? t('body.loading', { percent: Math.floor(status.ratio * 100) }) : t('body.preparing')}</p>
        </div>
      )}
      {failed && (
        <div className="stage-message" role="alert">
          <h2>{t('body.failed.title')}</h2>
          <p>{t(`body.failed.${status.why}`)}</p>
          <button type="button" className="quiet" onClick={() => setAttempt((n) => n + 1)}>{t('body.retry')}</button>
        </div>
      )}

      {viewer && !failed && (
        <>
          {!guiding && !turn && layers && (
            <div className="depth" id="depth">
              <Segmented label={t('body.depth')} showLabel value={String(depth)} onChange={(v) => setDepth(Number(v) as Depth)} options={['1', '2', '3'].map((v) => ({ value: v, label: t(`body.depth.${v}`) }))} />
            </div>
          )}
          <div className="stage-tools" role="group" aria-label={t('body.view')}>
            <button type="button" onClick={() => viewer.view('front')}>{t('body.view.front')}</button>
            <button type="button" onClick={() => viewer.view('back')}>{t('body.view.back')}</button>
            <button type="button" onClick={() => { viewer.view('side', side); setSide(side === 'L' ? 'R' : 'L'); }}>{t('body.view.side')}</button>
            <button type="button" className="icon-button" aria-label={t('body.reset')} title={t('body.reset')} onClick={() => viewer.home()}><WholeIcon /></button>
            <button type="button" className="icon-button" aria-label={t('body.zoomIn')} title={t('body.zoomIn')} onClick={() => viewer.zoom(1.3)}><PlusIcon /></button>
            <button type="button" className="icon-button" aria-label={t('body.zoomOut')} title={t('body.zoomOut')} onClick={() => viewer.zoom(1 / 1.3)}><MinusIcon /></button>
            {!guiding && !turn && <button type="button" className="icon-button" aria-label={t('body.depth')} title={t('body.depth')} aria-expanded={layers} onClick={() => { setLayers(!layers); if (layers) setDepth(1); }}><LayersIcon /></button>}
          </div>
          {guiding && (
            <ul className="legend" aria-label={t('body.legend')}>
              <li><i className="key key-pain" />{t('role.pain')}</li>
              {steps.some((s) => s.role === 'connected') && <li><i className="key key-connected" />{t('role.connected')}</li>}
            </ul>
          )}
          {turn && <ul className="legend" aria-label={t('body.legend')}><li><i className="key key-connected" />{t('routine.legend')}</li></ul>}
          {/* A turn has its own pause button. Only who has switched motion off starts the body here. */}
          {move && (!turn || still()) && (
            <div className="demo-bar" role="group" aria-label={t('demo.title')}>
              {needsArm && arm === 'failed' ? <p>{t('demo.failed')}</p> : (
                <>
                  <button type="button" className="icon-button" aria-label={t(playing ? 'demo.pause' : 'demo.play')} title={t(playing ? 'demo.pause' : 'demo.play')} onClick={demo.toggle}>{playing ? <PauseIcon /> : <PlayIcon />}</button>
                  <p>{t(`demo.move.${move.move}`)}</p>
                </>
              )}
            </div>
          )}
          {other && <button type="button" className="restart-here" onClick={() => onPick(other)}>{t('body.switch', { name: other.part ? partName(t, other.part) : regionName(t, other.regionId) })}</button>}
        </>
      )}
    </section>
  );
}
