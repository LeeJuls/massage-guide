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
 * One direction from which the painful spot and all its targets can be read.
 * If some lie on the front and some on the back, look from the side, turned a little towards the pain.
 */
export function planDirection(pain: ViewName, targets: readonly ViewName[], side: Side): V3 {
  const all = [pain, ...targets];
  const s = side === 'R' ? -1 : 1;
  const front = all.includes('front');
  const back = all.includes('back');
  if (front && back) return norm([s, 0.08, pain === 'back' ? -0.62 : 0.62]);
  if (all.includes('side') && (front || back)) return norm([s * 0.75, 0.05, front ? 1 : -1]);
  if (front) return norm([s * 0.15, 0.03, 1]);
  if (back) return norm([s * 0.15, 0.03, -1]);
  return viewDirection(pain, side);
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
export function placeNames(tags: readonly (Tag | null)[], marks: readonly P2[], w: number, mark = 20, height = 26): ('left' | 'right' | null)[] {
  const middle = marks.reduce((sum, p) => sum + p.x, 0) / (marks.length || 1);
  const taken: { x0: number; x1: number; y: number }[] = marks.map((m) => ({ x0: m.x - mark, x1: m.x + mark, y: m.y }));
  return tags.map((t, i) => {
    if (!t) return null;
    for (const side of t.x < middle - 2 ? (['left', 'right'] as const) : (['right', 'left'] as const)) {
      const [x0, x1] = side === 'right' ? [t.x + mark, t.x + mark + t.width] : [t.x - mark - t.width, t.x - mark];
      if (x0 < 4 || x1 > w - 4 || taken.some((o, k) => k !== i && Math.abs(o.y - t.y) < height && o.x0 < x1 && o.x1 > x0)) continue;
      taken.push({ x0, x1, y: t.y });
      return side;
    }
    return null;
  });
}

/** Pushes labels apart until no two are closer than `gap`, near their anchors and inside the box. They also keep clear of `fixed`. */
export function spreadLabels(anchors: readonly P2[], gap: number, box: { w: number; h: number; pad: number }, fixed: readonly P2[] = []): P2[] {
  const own = anchors.length;
  const p = [...anchors, ...fixed].map((a) => ({ ...a }));
  const clamp = (v: number, hi: number) => Math.min(Math.max(v, box.pad), Math.max(box.pad, hi - box.pad));
  for (let round = 0; round < 60; round++) {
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
    for (const q of p.slice(0, own)) { q.x = clamp(q.x, box.w); q.y = clamp(q.y, box.h); }
    if (!moved) break;
  }
  return p.slice(0, own);
}
