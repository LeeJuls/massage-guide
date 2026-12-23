import type { Side } from '../domain/plan';

export type V3 = readonly [number, number, number];
export type ViewName = 'front' | 'back' | 'side' | 'bottom';

const norm = ([x, y, z]: V3): V3 => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };

/** Direction from the body towards the camera. The body faces +Z and its left is +X. */
export function viewDirection(view: ViewName, side: Side): V3 {
  const s = side === 'R' ? -1 : 1;
  switch (view) {
    case 'front': return [0, 0, 1];
    case 'back': return [0, 0, -1];
    case 'side': return [s, 0, 0];
    case 'bottom': return norm([0, -1, 0.35]);
  }
}

/**
 * The direction from which most of the marks face the viewer; the painful spot counts a little more.
 * A straight view of the painful side wins a draw, because it is the easiest to recognise.
 * `look` is the direction from which the pain was pointed out. That face is never turned away: people lose their place when it is.
 */
export function planDirection(pain: ViewName, targets: readonly ViewName[], side: Side, look?: V3): V3 {
  const s = side === 'R' ? -1 : 1;
  const back = norm([s * 0.15, 0.03, -1]), front = norm([s * 0.15, 0.03, 1]);
  const between = (z: number) => norm([s * 0.85, 0.05, z]);
  const candidates: V3[] = [
    ...(pain === 'back' ? [back, between(-0.75), front, between(0.75)] : [front, between(0.75), back, between(-0.75)]),
    // Feet and calves are only seen together from low behind.
    ...(pain === 'bottom' || targets.includes('bottom') ? [viewDirection('bottom', side), norm([s * 0.3, -0.62, -0.8])] : []),
  ];
  if (pain === 'side') candidates.unshift(viewDirection('side', side));
  if (look) candidates.unshift(norm(look));
  const faces = (dir: V3) => { const v = look ? norm(look) : viewDirection(pain, side); return v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2] > (look ? 0.4 : 0.25); };
  const seen = (dir: V3, view: ViewName) => { const v = viewDirection(view, side); return v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2] > 0.25 ? 1 : 0; };
  const score = (dir: V3) => targets.reduce((n, t) => n + seen(dir, t), faces(dir) ? (look ? 99 : 1.5) : 0);
  return candidates.reduce((best, dir) => (score(dir) > score(best) ? dir : best));
}

/** Distance at which every point fits a perspective camera that looks at `centre` from `dir`. */
export function fitDistance(points: readonly V3[], centre: V3, dir: V3, fovDeg: number, aspect: number, margin = 1.1): number {
  const d = norm(dir);
  const right = Math.abs(d[1]) > 0.999 ? ([1, 0, 0] as V3) : norm([d[2], 0, -d[0]]);
  const up: V3 = [d[1] * right[2] - d[2] * right[1], d[2] * right[0] - d[0] * right[2], d[0] * right[1] - d[1] * right[0]];
  const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const tanV = Math.tan((fovDeg * Math.PI) / 360);
  const tanH = tanV * aspect;
  let dist = 0;
  for (const p of points) {
    const v: V3 = [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]];
    dist = Math.max(dist, dot(v, d) + margin * Math.max(Math.abs(dot(v, right)) / tanH, Math.abs(dot(v, up)) / tanV));
  }
  return dist;
}

export interface P2 { x: number; y: number }

export interface Tag { x: number; y: number; width: number }

/**
 * Chooses the side of its number on which each name goes: away from the group first, then the other side.
 * A name that would touch another name or leave the box is left out; the list beside the body still has it.
 */
export function placeNames(tags: readonly (Tag | null)[], marks: readonly P2[], w: number, blocked: readonly Rect[] = [], mark = 20, height = 26): ('left' | 'right' | null)[] {
  const middle = marks.reduce((sum, p) => sum + p.x, 0) / (marks.length || 1);
  const taken: { x0: number; x1: number; y: number }[] = marks.map((m) => ({ x0: m.x - mark, x1: m.x + mark, y: m.y }));
  return tags.map((t, i) => {
    if (!t) return null;
    for (const side of t.x < middle - 2 ? (['left', 'right'] as const) : (['right', 'left'] as const)) {
      const [x0, x1] = side === 'right' ? [t.x + mark, t.x + mark + t.width] : [t.x - mark - t.width, t.x - mark];
      if (x0 < 4 || x1 > w - 4 || taken.some((o, k) => k !== i && Math.abs(o.y - t.y) < height && o.x0 < x1 && o.x1 > x0)
        || blocked.some((r) => r.x0 < x1 && r.x1 > x0 && r.y0 < t.y + height / 2 && r.y1 > t.y - height / 2)) continue;
      taken.push({ x0, x1, y: t.y });
      return side;
    }
    return null;
  });
}

/** A gentle curve from `a` to `b` that bends away from the vertical line `middle`, so that lines to several muscles fan out. */
export function curve(a: P2, b: P2, middle: number, segments = 24): P2[] {
  const dx = b.x - a.x, dy = b.y - a.y;
  const away = (a.x + b.x) / 2 >= middle ? 1 : -1;
  // Of the two directions across the line, take the one that points outwards.
  const turn = Math.sign(-dy) === away ? 1 : -1;
  const c = { x: (a.x + b.x) / 2 - dy * turn * 0.22, y: (a.y + b.y) / 2 + dx * turn * 0.22 };
  return Array.from({ length: segments + 1 }, (_, i) => {
    const t = i / segments, u = 1 - t;
    return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
  });
}

export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** Moves a point that lies in a rectangle to the nearest edge that is still inside the box. */
function leave(p: P2, r: Rect, box: { w: number; h: number; pad: number }): boolean {
  if (p.x <= r.x0 || p.x >= r.x1 || p.y <= r.y0 || p.y >= r.y1) return false;
  const exits = [{ x: r.x0, y: p.y }, { x: r.x1, y: p.y }, { x: p.x, y: r.y0 }, { x: p.x, y: r.y1 }]
    .filter((e) => e.x >= box.pad && e.x <= box.w - box.pad && e.y >= box.pad && e.y <= box.h - box.pad)
    .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
  if (exits[0]) Object.assign(p, exits[0]);
  return exits.length > 0;
}

/**
 * Pushes labels apart until no two are closer than `gap`, near their anchors and inside the box.
 * They also keep clear of the points in `fixed` and of the `blocked` rectangles, such as the controls.
 */
export function spreadLabels(anchors: readonly P2[], gap: number, box: { w: number; h: number; pad: number }, fixed: readonly P2[] = [], blocked: readonly Rect[] = []): P2[] {
  const own = anchors.length;
  const p = [...anchors, ...fixed].map((a) => ({ ...a }));
  const walls = blocked.map((r) => ({ x0: r.x0 - gap / 2, y0: r.y0 - gap / 2, x1: r.x1 + gap / 2, y1: r.y1 + gap / 2 }));
  const clamp = (v: number, hi: number) => Math.min(Math.max(v, box.pad), Math.max(box.pad, hi - box.pad));
  for (let round = 0; round < 200; round++) {
    let moved = false;
    for (let i = 0; i < own; i++) for (let j = i + 1; j < p.length; j++) {
      const a = p[i]!, b = p[j]!;
      let dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d >= gap - 0.5) continue;
      // Coincident anchors get a fixed, repeatable direction.
      if (d < 0.01) { dx = Math.cos(i * 2.4 + 0.6); dy = Math.sin(i * 2.4 + 0.6); } else { dx /= d; dy /= d; }
      const push = j < own ? (gap - d) / 2 : gap - d;
      a.x -= dx * push; a.y -= dy * push;
      if (j < own) { b.x += dx * push; b.y += dy * push; }
      moved = true;
    }
    for (const q of p.slice(0, own)) { for (const r of walls) if (leave(q, r, box)) moved = true; q.x = clamp(q.x, box.w); q.y = clamp(q.y, box.h); }
    if (!moved) break;
  }
  return p.slice(0, own);
}
