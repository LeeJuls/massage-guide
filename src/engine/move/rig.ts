import type { V3 } from '../framing.ts';

/**
 * The joints of the mannequin. Everything is written for the left side (+X) and mirrored.
 * How much a point follows each joint is a function of its place alone, so neighbouring pieces of the body can never drift apart.
 */
export interface BoneDef {
  name: string; parent: string | null; at: V3;
  /** The bone whose share this one takes over from, where that is not its parent. */
  within?: string;
}

const SPINE: readonly (readonly [string, V3, number])[] = [
  // Name, joint, half the height over which the bend is spread.
  ['spine1', [0, 0.99, -0.035], 0.05], ['spine2', [0, 1.08, -0.028], 0.05], ['spine3', [0, 1.17, -0.036], 0.055], ['spine4', [0, 1.3, -0.055], 0.07],
];
export const FINGERS = ['little', 'ring', 'middle', 'index', 'thumb'] as const;
/** Knuckle, middle joint and tip of each finger of the left hand. */
export const FINGER_LINE: Record<(typeof FINGERS)[number], readonly [V3, V3, V3]> = {
  little: [[0.235, 0.8, 0.035], [0.231, 0.765, 0.045], [0.23, 0.725, 0.078]],
  ring: [[0.252, 0.8, 0.032], [0.25, 0.757, 0.041], [0.256, 0.715, 0.085]],
  middle: [[0.272, 0.8, 0.032], [0.276, 0.752, 0.042], [0.285, 0.702, 0.085]],
  index: [[0.292, 0.8, 0.035], [0.302, 0.752, 0.048], [0.316, 0.71, 0.078]],
  thumb: [[0.286, 0.846, 0.03], [0.318, 0.808, 0.058], [0.337, 0.762, 0.075]],
};
export const J = {
  hips: [0, 0.885, -0.012], neck: [0, 1.445, -0.035], head: [0, 1.545, -0.012], jaw: [0, 1.572, 0.002],
  girdle: [0.022, 1.4, 0.008], shoulder: [0.178, 1.372, -0.03], elbow: [0.218, 1.1, -0.03], wrist: [0.262, 0.868, 0.012],
  hip: [0.088, 0.885, -0.012], knee: [0.085, 0.437, -0.028], ankle: [0.077, 0.074, -0.037], toes: [0.092, 0.018, 0.065],
} as const satisfies Record<string, V3>;
const half = (a: V3, b: V3): V3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const midUpper = half(J.shoulder, J.elbow), midFore = half(J.elbow, J.wrist), midThigh = half(J.hip, J.knee);

/** Helpers in shoulder and hip that make half of the turn. Without them a wide swing would fold the skin through itself. */
export const HALVES = { cuff: 'upper', seat: 'thigh' } as const;
const WITHIN = new Map<string, string>(Object.entries(HALVES).map(([half, whole]) => [whole, half]));
const limb: readonly (readonly [string, string, V3])[] = [
  ['girdle', 'spine4', J.girdle], ['cuff', 'girdle', J.shoulder], ['upper', 'girdle', J.shoulder], ['roll', 'upper', midUpper], ['fore', 'roll', J.elbow], ['twist', 'fore', midFore], ['hand', 'twist', J.wrist],
  ...FINGERS.flatMap((f) => [[`${f}1`, 'hand', FINGER_LINE[f][0]], [`${f}2`, `${f}1`, FINGER_LINE[f][1]]] as const),
  ['seat', 'hips', J.hip], ['thigh', 'hips', J.hip], ['spin', 'thigh', midThigh], ['shin', 'spin', J.knee], ['foot', 'shin', J.ankle], ['toes', 'foot', J.toes],
];
const CENTRE = new Set(['hips', 'spine4']);

/** Parents come before their children. */
export const BONES: readonly BoneDef[] = [
  { name: 'hips', parent: null, at: J.hips },
  ...SPINE.map(([name, at], i) => ({ name, parent: i ? SPINE[i - 1]![0] : 'hips', at })),
  { name: 'neck', parent: 'spine4', at: J.neck }, { name: 'head', parent: 'neck', at: J.head }, { name: 'jaw', parent: 'head', at: J.jaw },
  ...(['L', 'R'] as const).flatMap((s) => limb.map(([name, parent, [x, y, z]]) => ({ name: name + s, parent: CENTRE.has(parent) ? parent : parent + s, at: [s === 'L' ? x : -x, y, z] as V3, ...(WITHIN.has(name) && { within: WITHIN.get(name)! + s }) }))),
];
export const INDEX = new Map(BONES.map((b, i) => [b.name, i]));

/** Muscles that cannot be seen from outside: counted in pictures of the resting body from 80 directions. Folded skin would press them through the surface. */
export const BURIED: ReadonlySet<string> = new Set([
  'cervical-erectors', 'cervical-multifidus', 'coracobrachialis', 'deep-hip-rotators', 'deep-neck-flexors', 'diaphragm', 'gluteus-minimus', 'lumbar-multifidus',
  'pectineus', 'pectoralis-minor', 'piriformis', 'psoas-major', 'pterygoids', 'serratus-posterior-inferior', 'serratus-posterior-superior', 'subscapularis', 'supinator',
  'thoracic-multifidus', 'vastus-intermedius', 'quadratus-lumborum', 'rhomboids', 'intercostals', 'suboccipitals', 'popliteus', 'supraspinatus',
]);

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v: number) => { const k = clamp(v); return k * k * (3 - 2 * k); };
/** 0 on the near side of a joint, 1 beyond it, even over `half` on both sides. */
const past = (d: number, half: number) => smooth(0.5 + d / (2 * half));
/** A line through points, by height from the top down. */
const curve = (points: readonly (readonly [number, number])[]) => (y: number): number => {
  if (y >= points[0]![0]) return points[0]![1];
  for (let i = 1; i < points.length; i++) { const [y1, v1] = points[i]!; if (y >= y1) { const [y0, v0] = points[i - 1]!; return v1 + ((y - y1) / (y0 - y1)) * (v0 - v1); } }
  return points.at(-1)![1];
};
/** Where the arm ends and the trunk begins. Below the armpit this line runs through the gap between them. */
const armEdge = curve([[1.44, 0.158], [1.25, 0.16], [1.17, 0.164], [1.04, 0.166], [0.95, 0.183], [0.86, 0.2], [0.7, 0.206]]);
const ARMPIT = 1.18;
/**
 * Above the armpit the arm passes softly into the trunk. From its top downwards the two skins part:
 * each keeps a share of the other at first and loses it over the next centimetres, so that the fold can open.
 */
function armShare(X: number, y: number, shift: number): number {
  const d = X - armEdge(y), k = past(d - shift, 0.045), hold = 1 - smooth((ARMPIT - y) / (d < 0 ? 0.11 : 0.055));
  return d < 0 ? k * hold : 1 - (1 - k) * hold;
}
const unit = (a: V3, b: V3): V3 => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, l = Math.hypot(...d); return [d[0] / l, d[1] / l, d[2] / l]; };
const along = (p: V3, at: V3, n: V3) => (p[0] - at[0]) * n[0] + (p[1] - at[1]) * n[1] + (p[2] - at[2]) * n[2];
const armAxis = unit(J.shoulder, J.wrist);
const foreAxis = unit(J.elbow, J.wrist);
const fromLine = (p: V3, a: V3, b: V3) => { const n = unit(a, b), l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), t = Math.min(l, Math.max(0, along(p, a, n))); return Math.hypot(p[0] - a[0] - n[0] * t, p[1] - a[1] - n[1] * t, p[2] - a[2] - n[2] * t); };

/** How far each joint carries a point along with it: 0 not at all, 1 fully. A joint further out never carries more than the one before it. */
function carried(x: number, y: number, z: number): Map<string, number> {
  const out = new Map<string, number>();
  const s = x < 0 ? 'R' : 'L', p: V3 = [Math.abs(x), y, z], X = p[0];
  const cuff = armShare(X, y, -0.02), arm = Math.min(cuff, armShare(X, y, 0.012));
  // The arm hangs beside the hips but belongs to the chest.
  const height = y + (1.4 - y) * cuff;
  for (const [name, at, half] of SPINE) out.set(name, past(height - at[1], half));
  const neck = past((y - J.neck[1]) * 0.92 + (z - J.neck[2]) * 0.25, 0.034) * (1 - smooth((X - 0.05) / 0.05) * smooth((1.53 - y) / 0.05)) * (1 - cuff);
  const head = neck * past((y - J.head[1]) * 0.8 + (z - J.head[2]) * 0.6 + 0.008, 0.026);
  out.set('neck', neck); out.set('head', head);
  out.set('jaw', head * smooth((z - 0.005) / 0.035) * smooth((1.568 - y) / 0.03));

  const girdle = Math.max(cuff, smooth((X - 0.02) / 0.115) * smooth((y - 1.19) / 0.15) * (1 - neck));
  out.set(`girdle${s}`, girdle); out.set(`cuff${s}`, cuff); out.set(`upper${s}`, arm);
  if (arm > 0) {
    // A limb turns around its own length bit by bit, not at the shoulder or the hip.
    const roll = arm * past(along(p, midUpper, armAxis), 0.1);
    const fore = roll * past(along(p, J.elbow, armAxis), 0.042);
    const twist = fore * past(along(p, midFore, foreAxis), 0.07);
    const hand = twist * past(along(p, J.wrist, foreAxis), 0.02);
    out.set(`roll${s}`, roll); out.set(`fore${s}`, fore); out.set(`twist${s}`, twist); out.set(`hand${s}`, hand);
    if (hand > 0) {
      let best = Infinity, finger: (typeof FINGERS)[number] = 'middle';
      for (const f of FINGERS) { const [a, b, c] = FINGER_LINE[f]; const d = Math.min(fromLine(p, a, b), fromLine(p, b, c)); if (d < best) { best = d; finger = f; } }
      const [a, b, c] = FINGER_LINE[finger];
      const first = hand * past(along(p, a, unit(a, b)) - (finger === 'thumb' ? 0.004 : 0), finger === 'thumb' ? 0.016 : 0.011);
      out.set(`${finger}1${s}`, first); out.set(`${finger}2${s}`, first * past(along(p, b, unit(a, c)), 0.009));
    }
  }
  // The fold of the hip runs from the front of the pelvis down to the crotch.
  const fold = (X - J.hip[0]) * 0.7071 + (J.hip[1] - y) * 0.7071, own = smooth(X / 0.035 + (y < 0.75 ? 1 : 0.2)) * (1 - cuff);
  const seat = past(fold + 0.02, 0.05) * own, thigh = Math.min(seat, past(fold - 0.025, 0.05) * own);
  out.set(`seat${s}`, seat);
  if (thigh > 0) {
    const spin = thigh * past(midThigh[1] - y, 0.15);
    const shin = spin * past(J.knee[1] - y, 0.05);
    const foot = shin * past((z - J.ankle[2]) * 0.5 + (J.ankle[1] - y) * 0.866, 0.022);
    out.set(`thigh${s}`, thigh); out.set(`spin${s}`, spin); out.set(`shin${s}`, shin); out.set(`foot${s}`, foot); out.set(`toes${s}`, foot * past(z - J.toes[2], 0.014));
  }
  return out;
}

/**
 * 0 where a point swings around the joint, which keeps limbs round; 1 where it takes the straight way between its bones.
 * In the armpit and the crotch, far from the joint, swinging would blow the skin up like a balloon.
 */
export function straight(x: number, y: number): number {
  const X = Math.abs(x);
  return Math.max(smooth((1.375 - y) / 0.08) * smooth((y - 1.06) / 0.05) * smooth((X - 0.07) / 0.04), 0.7 * smooth((0.06 - X) / 0.04) * smooth((0.86 - y) / 0.05) * smooth((y - 0.66) / 0.05));
}

const CHILDREN = BONES.map((b) => BONES.filter((c) => (c.within ?? c.parent) === b.name).map((c) => c.name));

/** The four bones that move a point most, and their shares, which add up to 1. */
export function shares(x: number, y: number, z: number, index: { [i: number]: number }, weight: { [i: number]: number }, o: number): void {
  const c = carried(x, y, z);
  c.set('hips', 1);
  const found: [number, number][] = [];
  BONES.forEach((b, i) => {
    const own = c.get(b.name) ?? 0;
    if (own <= 0) return;
    let w = own;
    for (const k of CHILDREN[i]!) w -= c.get(k) ?? 0;
    if (w > 0.002) found.push([i, w]);
  });
  found.sort((a, b) => b[1] - a[1]);
  const top = found.slice(0, 4);
  const sum = top.reduce((n, [, w]) => n + w, 0);
  for (let k = 0; k < 4; k++) { index[o + k] = top[k]?.[0] ?? 0; weight[o + k] = (top[k]?.[1] ?? 0) / sum; }
}
