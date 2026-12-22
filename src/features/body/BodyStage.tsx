import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Pick, Screen } from '../../app/state';
import { boneById, muscleById, muscles, regionById } from '../../domain/content';
import type { PlanStep } from '../../domain/plan';
import { download } from '../../engine/download';
import type { Depth, PickHit, Viewer } from '../../engine/viewer';
import { useI18n } from '../../i18n/i18n';
import { MinusIcon, PlusIcon, WholeIcon } from '../../ui/icons';
import { musclePlain, partName, regionName } from '../../ui/names';
import { Segmented } from '../../ui/Segmented';
import { highlightsFor, nearSide } from './highlights';
import { Overlay, type OverlayHandle } from './Overlay';

export type BodyStatus = { kind: 'loading'; ratio: number } | { kind: 'ready' } | { kind: 'failed'; why: 'webgl' | 'model' };

interface Props {
  screen: Screen;
  pick: Pick | null;
  plan: readonly PlanStep[];
  muscleId: string | null;
  onPick: (pick: Pick) => void;
  onOpen: (muscleId: string) => void;
  onStatus: (status: BodyStatus['kind']) => void;
}

const NONE: readonly PlanStep[] = [];
const regionOf = (p: { kind: 'muscle' | 'bone'; id: string }) => (p.kind === 'muscle' ? muscleById : boneById).get(p.id)?.regionId;

export function BodyStage({ screen, pick, plan, muscleId, onPick, onOpen, onStatus }: Props) {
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
  const [hover, setHover] = useState<PickHit | null>(null);
  const [other, setOther] = useState<Pick | null>(null);

  const guiding = screen === 'plan' || screen === 'method';
  const steps = guiding ? plan : NONE;

  // Handlers change with every render; the viewer is created once.
  const pickRef = useRef<(hit: PickHit) => void>(() => {});
  pickRef.current = (hit) => {
    const regionId = regionOf(hit);
    if (!regionId) return;
    const next: Pick = { regionId, side: hit.side, part: { kind: hit.kind, id: hit.id }, point: hit.point };
    if (!guiding) onPick(next);
    else if (hit.kind === 'muscle' && steps.some((s) => s.target.muscleId === hit.id)) { setOther(null); onOpen(hit.id); }
    else setOther(next); // Never throw away a running plan because of one stray tap.
  };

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
            hover: (hit, at) => {
              setHover((old) => (old?.id === hit?.id && old?.side === hit?.side ? old : hit));
              if (tip.current) tip.current.style.transform = `translate(${at.x}px, ${at.y}px)`;
            },
            pick: (hit) => pickRef.current(hit),
            frame: () => overlay.current?.layout(),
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
  const highlights = useMemo(() => highlightsFor(pick, screen, plan, muscles, viewOf), [pick, screen, plan, viewOf]);

  useEffect(() => {
    viewer?.setScene({ depth, mode: guiding ? 'explain' : 'explore', highlights, focus: screen === 'method' && muscleId && pick ? { id: muscleId, side: pick.side, view: viewOf(muscleId) } : null });
  }, [viewer, depth, guiding, highlights, screen, muscleId, pick, viewOf]);

  // The camera moves when the question changes, never because of a language or theme switch.
  const pickSide = pick?.side;
  const partId = pick?.part?.id;
  useEffect(() => {
    setOther(null);
    if (!viewer) return;
    const view = viewOf(null);
    if (!region || !pickSide) { viewer.home(); return; }
    setSide(nearSide(pickSide));
    if (screen === 'method' && muscleId) {
      viewer.framePart({ kind: 'muscle', id: muscleId, side: pickSide }, viewOf(muscleId));
    } else if (screen === 'plan') {
      viewer.framePlan(view, plan.map((s) => viewOf(s.target.muscleId)), pickSide);
    } else viewer.framePlan(view, [], pickSide, 0.16);
  }, [viewer, screen, region, pickSide, partId, muscleId, plan, viewOf]);

  const failed = status.kind === 'failed';
  return (
    <section className="stage" aria-label={t('app.body')} data-status={status.kind}>
      <div className="stage-view" ref={host}>
        <canvas ref={canvas} key={attempt} tabIndex={status.kind === 'ready' ? 0 : -1} role="application" aria-label={t('body.canvas')} hidden={failed} />
        {viewer && pick && !failed && <Overlay ref={overlay} viewer={viewer} pick={pick} steps={steps} activeId={screen === 'method' ? muscleId : null} onOpen={onOpen} />}
        <div className="tip" ref={tip} data-on={hover !== null && status.kind === 'ready'} aria-hidden="true">
          {hover && <div><strong>{partName(t, hover)}</strong><span>{hover.kind === 'muscle' ? musclePlain(t, hover.id) : regionName(t, regionOf(hover) ?? '')}</span></div>}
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
          <div className="stage-tools" role="group" aria-label={t('body.view')}>
            <button type="button" onClick={() => viewer.view('front')}>{t('body.view.front')}</button>
            <button type="button" onClick={() => viewer.view('back')}>{t('body.view.back')}</button>
            <button type="button" onClick={() => { viewer.view('side', side); setSide(side === 'L' ? 'R' : 'L'); }}>{t('body.view.side')}</button>
            <button type="button" className="icon-button" aria-label={t('body.reset')} title={t('body.reset')} onClick={() => viewer.home()}><WholeIcon /></button>
            <button type="button" className="icon-button" aria-label={t('body.zoomIn')} title={t('body.zoomIn')} onClick={() => viewer.zoom(1.3)}><PlusIcon /></button>
            <button type="button" className="icon-button" aria-label={t('body.zoomOut')} title={t('body.zoomOut')} onClick={() => viewer.zoom(1 / 1.3)}><MinusIcon /></button>
          </div>
          {guiding ? (
            <ul className="legend" aria-label={t('body.legend')}>
              <li><i className="key key-pain" />{t('role.pain')}</li>
              {steps.some((s) => s.target.role === 'local') && <li><i className="key key-local" />{t('role.local')}</li>}
              {steps.some((s) => s.target.role === 'connected') && <li><i className="key key-connected" />{t('role.connected')}</li>}
            </ul>
          ) : (
            <div className="depth">
              <Segmented label={t('body.depth')} showLabel value={String(depth)} onChange={(v) => setDepth(Number(v) as Depth)} options={['1', '2', '3'].map((v) => ({ value: v, label: t(`body.depth.${v}`) }))} />
            </div>
          )}
          {other && <button type="button" className="restart-here" onClick={() => onPick(other)}>{t('body.switch', { name: other.part ? partName(t, other.part) : regionName(t, other.regionId) })}</button>}
        </>
      )}
    </section>
  );
}
