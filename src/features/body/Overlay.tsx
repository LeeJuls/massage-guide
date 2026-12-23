import { useImperativeHandle, useMemo, useRef, type Ref } from 'react';
import type { Pick } from '../../app/state';
import { regionById } from '../../domain/content';
import { byArea, type PlanStep } from '../../domain/plan';
import { curve, placeNames, spreadLabels } from '../../engine/framing';
import type { Viewer } from '../../engine/viewer';
import { useI18n } from '../../i18n/i18n';
import { regionName } from '../../ui/names';
import { StepMark } from '../../ui/StepMark';
import { markOf } from './highlights';

export interface OverlayHandle { layout: () => void }

interface Props {
  ref: Ref<OverlayHandle>;
  viewer: Viewer;
  pick: Pick;
  steps: readonly PlanStep[];
  activeId: string | null;
  /** A demonstration is on the body: the open area needs no number, and the lines step back. */
  demo: boolean;
  onOpen: (muscleId: string) => void;
}

/** The one moving moment: once the body has turned, a line sets off to each area in the order to work on it, and its number appears on arrival. */
const PATH = { wait: 1000, step: 300, travel: 480 };

type Point = NonNullable<ReturnType<Viewer['anchor']>>;

/** Numbers, the pain mark and the connecting lines. Positions are written straight to the DOM once per drawn frame. */
export function Overlay({ ref, viewer, pick, steps, activeId, demo, onOpen }: Props) {
  const { t } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const areas = useMemo(() => byArea(steps).map(([first]) => first!), [steps]);
  const activeArea = steps.find((s) => s.target.muscleId === activeId)?.regionId ?? null;
  const journey = useRef<{ steps: readonly PlanStep[]; start: number } | null>(null);

  const points = useMemo(() => {
    const middle = (regionId: string) => {
      const { side, dir } = markOf(regionId, pick.side, regionId === pick.regionId ? pick.look : undefined);
      return viewer.anchorArea(regionId, side, dir);
    };
    const { part } = pick;
    const pain: Point | null = pick.point ? viewer.anchorAt(pick.point)
      : (part && viewer.anchor({ ...part, side: pick.side }, regionById.get(pick.regionId)?.view ?? 'front')) || middle(pick.regionId);
    const marks = areas.map((step) => {
      // An area without skin of its own, such as one deep muscle, is marked at that muscle.
      const at = middle(step.regionId) ?? viewer.anchor({ kind: 'muscle', id: step.target.muscleId, side: pick.side }, regionById.get(step.regionId)?.view ?? 'front');
      return { step, at, linked: step.role === 'connected' && at !== null && pain !== null };
    });
    return { pain, marks };
  }, [viewer, pick, areas]);

  useImperativeHandle(ref, () => ({
    layout() {
      const el = root.current;
      if (!el) return;
      const { w, h: full } = viewer.viewport;
      const phone = matchMedia('(max-width: 760px)').matches;
      // On a phone the sheet covers the lowest strip of the picture.
      const h = full - (phone ? 20 : 0);
      const blocked = [...(el.closest('.stage')?.querySelectorAll<HTMLElement>('.stage-tools, .legend, .demo-bar') ?? [])]
        .map((c) => ({ x0: c.offsetLeft, y0: c.offsetTop, x1: c.offsetLeft + c.offsetWidth, y1: c.offsetTop + c.offsetHeight }));
      const place = (node: HTMLElement | null, x: number, y: number) => { if (node) node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`; };
      const node = <T extends Element>(name: string) => el.querySelector<T>(`[data-at="${name}"]`);

      const painAt = points.pain && viewer.project(points.pain);
      const pin = node<HTMLElement>('pain');
      if (pin) pin.hidden = !painAt;
      if (painAt) place(pin, painAt.x, painAt.y);

      const guide = demo ? viewer.demoGuide : null;
      const way = guide?.points.map((p) => viewer.project(p)).map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
      for (const kind of ['way-halo', 'way']) {
        const line = node<SVGElement>(kind);
        if (way) line?.setAttribute('d', way); else line?.removeAttribute('d');
        if (kind === 'way') line?.setAttribute('marker-start', guide?.kind === 'both-ways' ? 'url(#way-tip)' : '');
      }

      // Shown once per plan; coming back from a method does not play it again.
      if (journey.current?.steps !== steps) journey.current = { steps, start: matchMedia('(prefers-reduced-motion: reduce)').matches ? -Infinity : performance.now() };
      const since = activeId ? Infinity : performance.now() - journey.current.start - PATH.wait;
      const arrived = (i: number) => Math.min(1, Math.max(0, (since - i * PATH.step) / PATH.travel));
      if (areas.length && arrived(areas.length - 1) < 1) viewer.request();

      // Numbers outside the picture are hidden, not piled up along its edge.
      const inView = (p: { x: number; y: number }) => p.x > -10 && p.y > -10 && p.x < w + 10 && p.y < h + 10;
      const all = points.marks.flatMap((m) => (m.at ? [{ ...m, a: viewer.project(m.at) }] : []));
      for (const m of all) { const label = node<HTMLElement>(m.step.regionId); if (label) label.hidden = !inView(m.a); node(`lead-${m.step.regionId}`)?.removeAttribute('d'); }
      const seen = all.filter((m) => inView(m.a));
      // The pain mark stays where the pain is; numbers make room for it.
      const spots = spreadLabels(seen.map((m) => m.a), phone ? 38 : 44, { w, h, pad: 24 }, painAt && inView(painAt) ? [painAt] : [], blocked);
      const names = placeNames(
        seen.map((m, i) => { const width = node<HTMLElement>(m.step.regionId)?.querySelector<HTMLElement>('.body-mark-name')?.offsetWidth; return width ? { ...spots[i]!, width } : null; }),
        spots, w, blocked,
      );
      const middle = viewer.project(viewer.anchorAt([0, points.pain?.y ?? 1, 0])).x;
      for (const m of all) {
        const id = m.step.regionId;
        const k = arrived(m.step.number - 1);
        node(id)?.toggleAttribute('data-coming', k < 1);
        if (!m.linked || !painAt) continue;
        // The line ends at the number, wherever that had to move.
        const path = curve(painAt, spots[seen.indexOf(m)] ?? m.a, middle);
        const d = path.slice(0, k ? Math.ceil((1 - (1 - k) ** 2) * (path.length - 1)) + 1 : 0).map((q, i) => `${i ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join('');
        for (const kind of ['halo', 'line']) node<SVGElement>(`${kind}-${id}`)?.setAttribute('d', d);
      }
      seen.forEach((m, i) => {
        const id = m.step.regionId;
        const { a } = m, s = spots[i]!;
        const label = node<HTMLElement>(id);
        place(label, s.x, s.y);
        label?.toggleAttribute('data-behind', !a.facing);
        label?.setAttribute('data-name', names[i] ?? 'none');
        if (arrived(m.step.number - 1) === 1) node<SVGElement>(`lead-${id}`)?.setAttribute('d', `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${s.x.toFixed(1)} ${s.y.toFixed(1)}`);
      });
    },
  }), [viewer, points, steps, activeId, demo]);

  return (
    <div className="overlay" ref={root} data-demo={demo}>
      <svg aria-hidden="true">
        {points.marks.map(({ step: { regionId, role }, linked }) => (
          <g key={regionId} data-dim={activeArea !== null && activeArea !== regionId}>
            <path data-at={`lead-${regionId}`} className={`lead-line lead-${role}`} />
            {linked && <><path data-at={`halo-${regionId}`} className="link-halo" /><path data-at={`line-${regionId}`} className="link-line" /></>}
          </g>
        ))}
        <defs><marker id="way-tip" viewBox="0 0 12 12" refX="7" refY="6" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M2 1.5L9 6L2 10.5" className="way-tip" /></marker></defs>
        <path data-at="way-halo" className="way-halo" /><path data-at="way" className="way" markerEnd="url(#way-tip)" />
      </svg>
      <span className="pain-pin" data-at="pain" aria-hidden="true" hidden />
      {points.marks.map(({ step: { number, target, regionId, role }, at }) => at && (
        <button
          key={regionId} type="button" className="body-mark" data-at={regionId} data-active={activeArea === regionId}
          aria-label={`${number}. ${regionName(t, regionId)}`} onClick={() => onOpen(target.muscleId)}
        >
          <StepMark number={number} role={role} />
          {role === 'connected' && <span className="body-mark-name">{regionName(t, regionId)}</span>}
        </button>
      ))}
    </div>
  );
}
