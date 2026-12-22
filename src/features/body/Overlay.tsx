import { useImperativeHandle, useMemo, useRef, type Ref } from 'react';
import type { Pick } from '../../app/state';
import { boneById, muscleById, muscles, regionById } from '../../domain/content';
import type { PlanStep } from '../../domain/plan';
import { curve, placeNames, spreadLabels } from '../../engine/framing';
import type { Viewer } from '../../engine/viewer';
import { useI18n } from '../../i18n/i18n';
import { muscleName, regionName } from '../../ui/names';
import { StepMark } from '../../ui/StepMark';
import { areaMuscles } from './highlights';

export interface OverlayHandle { layout: () => void }

interface Props {
  ref: Ref<OverlayHandle>;
  viewer: Viewer;
  pick: Pick;
  steps: readonly PlanStep[];
  activeId: string | null;
  /** A demonstration is on the body: the open muscle needs no number, and the lines step back. */
  demo: boolean;
  onOpen: (muscleId: string) => void;
}

/** The one moving moment: once the body has turned, a line sets off to each muscle in the order to massage it, and its number appears on arrival. */
const PATH = { wait: 1000, step: 300, travel: 480 };

type Point = NonNullable<ReturnType<Viewer['anchor']>>;

/** Numbers, the pain mark and the connecting lines. Positions are written straight to the DOM once per drawn frame. */
export function Overlay({ ref, viewer, pick, steps, activeId, demo, onOpen }: Props) {
  const { t } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const journey = useRef<{ steps: readonly PlanStep[]; start: number } | null>(null);

  const points = useMemo(() => {
    const view = regionById.get(pick.regionId)?.view ?? 'front';
    const of = (kind: 'muscle' | 'bone', id: string, v = view) => viewer.anchor({ kind, id, side: pick.side }, v);
    let pain: Point | null = null;
    if (pick.point) { pain = viewer.anchorAt(pick.point); }
    else if (pick.part) { pain = of(pick.part.kind, pick.part.id); }
    else {
      // Neck, back and knee are found by their bones; the muscles there reach far beyond the area.
      const bones = [...boneById].filter(([id, b]) => b.regionId === pick.regionId && (id === 'patella' || (pick.side === 'C' && /-[ctl]\d+$/.test(id)))).flatMap(([id]) => of('bone', id) ?? []);
      const all = bones.length ? bones : areaMuscles(muscles, pick.regionId).flatMap((m) => of('muscle', m.id) ?? []);
      const mean = all[0]?.clone().multiplyScalar(0);
      for (const p of all) mean!.addScaledVector(p, 1 / all.length);
      pain = mean ? all.reduce((a, b) => (b.distanceTo(mean) < a.distanceTo(mean) ? b : a)) : null;
    }
    const marks = steps.map((s) => {
      const regionId = muscleById.get(s.target.muscleId)?.regionId ?? pick.regionId;
      const at = of('muscle', s.target.muscleId, regionById.get(regionId)?.view);
      return { step: s, regionId, at, linked: s.target.role === 'connected' && at !== null && pain !== null };
    });
    return { pain, marks };
  }, [viewer, pick, steps]);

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
      if (steps.length && arrived(steps.length - 1) < 1) viewer.request();

      // Numbers outside the picture are hidden, not piled up along its edge.
      const inView = (p: { x: number; y: number }) => p.x > -10 && p.y > -10 && p.x < w + 10 && p.y < h + 10;
      const all = points.marks.flatMap((m) => (m.at ? [{ ...m, a: viewer.project(m.at) }] : []));
      for (const m of all) { const label = node<HTMLElement>(m.step.target.muscleId); if (label) label.hidden = !inView(m.a); node(`lead-${m.step.target.muscleId}`)?.removeAttribute('d'); }
      const seen = all.filter((m) => inView(m.a));
      // The pain mark stays where the pain is; numbers make room for it.
      const spots = spreadLabels(seen.map((m) => m.a), phone ? 38 : 44, { w, h, pad: 24 }, painAt && inView(painAt) ? [painAt] : [], blocked);
      const names = placeNames(
        seen.map((m, i) => { const width = node<HTMLElement>(m.step.target.muscleId)?.querySelector<HTMLElement>('.body-mark-name')?.offsetWidth; return width ? { ...spots[i]!, width } : null; }),
        spots, w, blocked,
      );
      const middle = viewer.project(viewer.anchorAt([0, points.pain?.y ?? 1, 0])).x;
      for (const m of all) {
        const id = m.step.target.muscleId;
        const k = arrived(m.step.number - 1);
        node(id)?.toggleAttribute('data-coming', k < 1);
        if (!m.linked || !painAt) continue;
        // The line ends at the number, wherever that had to move.
        const path = curve(painAt, spots[seen.indexOf(m)] ?? m.a, middle);
        const d = path.slice(0, k ? Math.ceil((1 - (1 - k) ** 2) * (path.length - 1)) + 1 : 0).map((q, i) => `${i ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join('');
        for (const kind of ['halo', 'line']) node<SVGElement>(`${kind}-${id}`)?.setAttribute('d', d);
      }
      seen.forEach((m, i) => {
        const id = m.step.target.muscleId;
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
        {points.marks.map(({ step: { target }, linked }) => (
          <g key={target.muscleId} data-dim={activeId !== null && activeId !== target.muscleId}>
            <path data-at={`lead-${target.muscleId}`} className={`lead-line lead-${target.role}`} />
            {linked && <><path data-at={`halo-${target.muscleId}`} className="link-halo" /><path data-at={`line-${target.muscleId}`} className="link-line" /></>}
          </g>
        ))}
        <defs><marker id="way-tip" viewBox="0 0 12 12" refX="7" refY="6" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M2 1.5L9 6L2 10.5" className="way-tip" /></marker></defs>
        <path data-at="way-halo" className="way-halo" /><path data-at="way" className="way" markerEnd="url(#way-tip)" />
      </svg>
      <span className="pain-pin" data-at="pain" aria-hidden="true" hidden />
      {points.marks.map(({ step: { number, target }, regionId, at }) => at && (
        <button
          key={target.muscleId} type="button" className="body-mark" data-at={target.muscleId} data-active={activeId === target.muscleId}
          aria-label={`${number}. ${regionName(t, regionId)}, ${muscleName(t, target.muscleId)}`} onClick={() => onOpen(target.muscleId)}
        >
          <StepMark number={number} role={target.role} />
          {target.role === 'connected' && <span className="body-mark-name">{regionName(t, regionId)}</span>}
        </button>
      ))}
    </div>
  );
}
