import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Limb, Posture } from '../../domain/schema.ts';
import type { V3 } from '../framing.ts';
import { BONES, FINGERS, HALVES, INDEX, J } from './rig.ts';

const RAD = Math.PI / 180;
type S = 'L' | 'R';
const vec = (v: readonly number[]) => new Vector3(v[0], v[1], v[2]);
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const about = (axis: Vector3, deg: number) => new Quaternion().setFromAxisAngle(axis, deg * RAD);
const REST = BONES.map((b) => vec(b.at));
const PARENT = BONES.map((b) => (b.parent ? INDEX.get(b.parent)! : -1));

/** Where every bone is: a point `p` of the resting body lies at `turn * (p - joint) + at`. */
export interface Solved { turn: Quaternion[]; at: Vector3[] }

const at = (s: Solved, bone: number, p: Vector3) => p.clone().sub(REST[bone]!).applyQuaternion(s.turn[bone]!).add(s.at[bone]!);
export const pointOn = (s: Solved, bone: string, p: V3): Vector3 => at(s, INDEX.get(bone)!, vec(p));

/** Turns two directions of the resting body onto two others. The first is met exactly. */
function facing(a0: Vector3, b0: Vector3, a1: Vector3, b1: Vector3): Quaternion {
  const basis = (a: Vector3, b: Vector3) => {
    const u = a.clone().normalize(), v = b.clone().addScaledVector(u, -b.dot(u));
    if (v.lengthSq() < 1e-8) v.copy(Math.abs(u.x) < 0.8 ? X : Y).addScaledVector(u, -u.dot(Math.abs(u.x) < 0.8 ? X : Y));
    v.normalize();
    return new Matrix4().makeBasis(u, v, u.clone().cross(v));
  };
  return new Quaternion().setFromRotationMatrix(basis(a1, b1).multiply(basis(a0, b0).transpose()));
}

/** Everything a limb needs: where its end is, which way that end faces, and which way the joint in the middle points. */
interface End { at: Vector3; turn: Quaternion; pole: Vector3 }

/** The two kinds of limb. `hinge` is the axis around which the middle joint folds, `ahead` where hand or foot point, `face` where palm or sole face. */
const KIND = {
  arm: { bones: ['upper', 'fore', 'hand'], roll: 'roll', hinge: new Vector3(-1, 0, 0), ahead: new Vector3(0, -0.954, 0.3), face: new Vector3(0, 0.3, 0.954), touch: { palm: [0.264, 0.818, 0.053], tips: [0.272, 0.712, 0.09], wrist: J.wrist, ball: [0.264, 0.818, 0.053], top: [0.27, 0.8, 0.012] } },
  leg: { bones: ['thigh', 'shin', 'foot'], roll: 'spin', hinge: new Vector3(1, 0, 0), ahead: new Vector3(0, 0, 1), face: new Vector3(0, -1, 0), touch: { palm: [0.08, 0, 0.03], tips: [0.1, 0.004, 0.12], wrist: J.ankle, ball: [0.1, 0.004, 0.065], top: [0.1, 0.034, 0.105] } },
} as const;
type Kind = keyof typeof KIND;
/** The points of hand and foot that can be put somewhere, on the resting body. */
export const TOUCH = { arm: KIND.arm.touch, leg: KIND.leg.touch } as const;
const LIMB: Record<Kind, RegExp> = { arm: /^(upper|roll|fore|twist|hand|little|ring|middle|index|thumb)/, leg: /^(thigh|spin|shin|foot|toes)/ };

const flip = (v: Vector3, s: S) => (s === 'R' ? new Vector3(-v.x, v.y, v.z) : v.clone());
const flipQ = (q: Quaternion, s: S) => (s === 'R' ? new Quaternion(q.x, -q.y, -q.z, q.w) : q);

/** Turns a posture into the place of every bone. `k` runs from the first posture to the second. */
export function solve(a: Posture, b: Posture, k: number): Solved {
  const mix = (p: readonly number[] | undefined, q: readonly number[] | undefined, n = 3) => Array.from({ length: n }, (_, i) => (p?.[i] ?? 0) + ((q?.[i] ?? 0) - (p?.[i] ?? 0)) * k);
  const out: Solved = { turn: BONES.map(() => new Quaternion()), at: REST.map((v) => v.clone()) };
  const put = (name: string, turn: Quaternion) => {
    const i = INDEX.get(name)!, p = PARENT[i]!;
    out.turn[i]!.copy(turn);
    out.at[i]!.copy(at(out, p, REST[i]!));
  };
  const child = (name: string, local: Quaternion) => put(name, out.turn[PARENT[INDEX.get(name)!]!]!.clone().multiply(local));

  const hips = (p: Posture) => vec(p.root?.at ?? J.hips);
  const turned = (p: Posture) => { const [pitch, yaw, roll] = p.root?.turn ?? [0, 0, 0]; return about(Y, yaw!).multiply(about(X, pitch!)).multiply(about(Z, roll!)); };
  out.at[0]!.copy(hips(a).lerp(hips(b), k));
  out.turn[0]!.copy(turned(a).slerp(turned(b), k));

  // Forward, to the left, turned to the left; shared by the joints of that stretch of the spine.
  const bend = ([forward, side, turn]: number[], part: number) => about(Y, turn! * part).multiply(about(Z, -side! * part)).multiply(about(X, forward! * part));
  const low = mix(a.waist, b.waist), high = mix(a.chest, b.chest), neck = mix(a.neck, b.neck), head = mix(a.head, b.head);
  child('spine1', bend(low, 0.5)); child('spine2', bend(low, 0.5));
  child('spine3', bend(high, 0.5)); child('spine4', bend(high, 0.5));
  child('neck', bend(neck, 0.55)); child('head', bend(neck, 0.45).multiply(bend(head, 1)));
  child('jaw', about(X, mix([a.jaw ?? 0], [b.jaw ?? 0], 1)[0]!));
  for (const s of ['L', 'R'] as const) {
    const [up, forward] = mix(a[`girdle${s}`], b[`girdle${s}`], 2);
    child(`girdle${s}`, flipQ(about(Y, -forward!).multiply(about(Z, up!)), s));
  }

  const ends = (kind: Kind, s: S) => {
    const p = a[`${kind}${s}`], q = b[`${kind}${s}`];
    const one = endOf(out, kind, s, p), two = p === q || JSON.stringify(p) === JSON.stringify(q) ? one : endOf(out, kind, s, q);
    if (one === two) return one;
    // Along the floor or a wall the way is straight. Anywhere else the limb swings around its joint instead of passing through it.
    const place = (l: Limb | undefined) => (l && 'on' in l ? l.on : null);
    const root = INDEX.get(KIND[kind].bones[0] + s)!, centre = at(out, PARENT[root]!, REST[root]!);
    const free = place(p) === null || place(p) !== place(q);
    return { at: free ? swing(one.at.clone().sub(centre), two.at.clone().sub(centre), k).add(centre) : one.at.clone().lerp(two.at, k), turn: one.turn.clone().slerp(two.turn, k), pole: one.pole.clone().lerp(two.pole, k).normalize() };
  };
  for (const kind of ['leg', 'arm'] as const) {
    // A hand that holds the other arm waits until that arm is in place.
    const waits = (s: S) => [a, b].some((p) => { const l = p[`${kind}${s}`]; return l !== undefined && 'on' in l && LIMB[kind].test(l.on) && !l.on.endsWith(s); });
    for (const s of waits('L') ? (['R', 'L'] as const) : (['L', 'R'] as const)) reach(out, kind, s, ends(kind, s), put, child);
  }
  halve(out);
  for (const s of ['L', 'R'] as const) {
    const [first, second, thumb] = mix(a[`fingers${s}`], b[`fingers${s}`]);
    for (const f of FINGERS) {
      const fold = f === 'thumb' ? new Vector3(-0.35, 0.9, -0.3).normalize() : new Vector3(-1, 0, 0);
      child(`${f}1${s}`, flipQ(about(fold, f === 'thumb' ? -thumb! : first!), s));
      child(`${f}2${s}`, flipQ(about(f === 'thumb' ? new Vector3(-0.7, 0.5, -0.5).normalize() : fold, f === 'thumb' ? -thumb! * 0.8 : second!), s));
    }
    child(`toes${s}`, about(X, -mix([a[`toes${s}`] ?? 0], [b[`toes${s}`] ?? 0], 1)[0]!));
  }
  return out;
}

/** From one direction and length to another, along an arc. */
function swing(a: Vector3, b: Vector3, k: number): Vector3 {
  const u = a.clone().normalize(), turn = new Quaternion().slerp(new Quaternion().setFromUnitVectors(u, b.clone().normalize()), k);
  return u.applyQuaternion(turn).multiplyScalar(a.length() + (b.length() - a.length()) * k);
}

/** The helpers in shoulder and hip follow the limb half of the way. */
function halve(s: Solved): void {
  for (const side of ['L', 'R']) for (const [half, whole] of Object.entries(HALVES)) {
    const h = INDEX.get(half + side)!, w = INDEX.get(whole + side)!;
    s.turn[h]!.copy(s.turn[PARENT[w]!]!).slerp(s.turn[w]!, 0.5);
    s.at[h]!.copy(s.at[w]!);
  }
}

const joint = (n: string, s: S) => INDEX.get(n + s)!;

/** Works out where the end of a limb belongs while the trunk is where it is now. */
function endOf(now: Solved, kind: Kind, s: S, limb: Limb | undefined): End {
  const def = KIND[kind];
  const [upper, lower, end] = def.bones.map((n) => joint(n, s)) as [number, number, number];
  const parent = now.turn[PARENT[upper]!]!, root = at(now, PARENT[upper]!, REST[upper]!);
  if (limb && 'on' in limb) {
    const base = limb.on === 'floor' ? null : INDEX.get(limb.on)!;
    // On the right side of the body everything is written as seen in a mirror.
    const local = (v: readonly number[]) => (base === null ? vec(v) : vec(v).applyQuaternion(now.turn[base]!));
    const target = base === null ? vec(limb.at) : at(now, base, vec(limb.at));
    const turn = facing(flip(def.face, s), flip(def.ahead, s), local(limb.face), local(limb.ahead));
    const from = flip(vec(def.touch[limb.by ?? 'palm']), s);
    return { at: target.sub(from.sub(REST[end]!).applyQuaternion(turn)), turn, pole: vec(limb.pole).normalize() };
  }
  const [flex = 0, aside = 0, spin = 0] = limb?.turn ?? [];
  const [e0 = 0, e1 = 0, e2 = 0] = limb?.end ?? [];
  const q1 = parent.clone().multiply(flipQ(about(Z, aside).multiply(about(X, -flex)).multiply(about(Y, spin)), s));
  const fold = limb?.fold ?? 0;
  const q2 = q1.clone().multiply(flipQ(about(def.hinge, fold), s));
  const mid = REST[lower]!.clone().sub(REST[upper]!).applyQuaternion(q1).add(root);
  const tip = REST[end]!.clone().sub(REST[lower]!).applyQuaternion(q2).add(mid);
  // Palm or toes up, towards the thumb or outwards, and the turn of the forearm or shin.
  const q3 = q2.clone().multiply(flipQ(about(Y, e2).multiply(about(Z, e1)).multiply(about(X, -e0)), s));
  const hinge = flip(def.hinge, s).multiplyScalar(s === 'R' ? -1 : 1).applyQuaternion(q1);
  return { at: tip, turn: q3, pole: tip.clone().sub(root).normalize().cross(hinge) };
}

/** Folds a limb of two bones so that its end arrives where it should. */
function reach(now: Solved, kind: Kind, s: S, end: End, put: (n: string, q: Quaternion) => void, child: (n: string, q: Quaternion) => void): void {
  const def = KIND[kind];
  const [u, l, e] = def.bones.map((n) => joint(n, s)) as [number, number, number];
  const root = at(now, PARENT[u]!, REST[u]!);
  const one = REST[l]!.clone().sub(REST[u]!), two = REST[e]!.clone().sub(REST[l]!);
  const a = one.length(), b = two.length();
  const way = end.at.clone().sub(root), far = Math.min((a + b) * 0.9995, Math.max(Math.abs(a - b) * 1.02, way.length()));
  way.normalize();
  const pole = end.pole.clone().addScaledVector(way, -end.pole.dot(way)).normalize();
  const cos = (a * a + far * far - b * b) / (2 * a * far), sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  const mid = root.clone().addScaledVector(way, a * cos).addScaledVector(pole, a * sin);
  const tip = root.clone().addScaledVector(way, far);
  const hinge = pole.clone().cross(way);
  const rest = flip(def.hinge, s).multiplyScalar(s === 'R' ? -1 : 1);
  const whole = facing(one, rest, mid.clone().sub(root), hinge);
  // First the way it points, seen from the trunk; the turn around its own length follows further down.
  const trunk = now.turn[PARENT[u]!]!, way0 = one.clone().normalize();
  put(def.bones[0] + s, trunk.clone().multiply(new Quaternion().setFromUnitVectors(way0, one.clone().applyQuaternion(trunk.clone().invert().multiply(whole)).normalize())));
  put(def.roll + s, whole);
  const lower = facing(two, rest, tip.clone().sub(mid), hinge);
  put(def.bones[1] + s, lower);
  if (kind === 'arm') {
    // Turning the palm happens along the whole forearm, not in the wrist.
    const local = lower.clone().invert().multiply(end.turn), axis = two.clone().normalize();
    const d = local.x * axis.x + local.y * axis.y + local.z * axis.z;
    const turn = 2 * Math.atan2(d, local.w);
    child(`twist${s}`, new Quaternion().setFromAxisAngle(axis, (turn > Math.PI ? turn - 2 * Math.PI : turn < -Math.PI ? turn + 2 * Math.PI : turn) * 0.55));
  }
  put(def.bones[2] + s, end.turn);
}

/** Between two solved postures, joint by joint, so that limbs swing instead of shrinking. */
export function between(a: Solved, b: Solved, k: number): Solved {
  const out: Solved = { turn: [], at: [] };
  BONES.forEach((_, i) => {
    const p = PARENT[i]!;
    if (p < 0) { out.turn.push(a.turn[i]!.clone().slerp(b.turn[i]!, k)); out.at.push(a.at[i]!.clone().lerp(b.at[i]!, k)); return; }
    const local = (s: Solved) => s.turn[p]!.clone().invert().multiply(s.turn[i]!);
    out.turn.push(out.turn[p]!.clone().multiply(local(a).slerp(local(b), k)));
    out.at.push(at(out, p, REST[i]!));
  });
  halve(out);
  return out;
}

const TWIN = BONES.map(({ name }) => INDEX.get(name.replace(/[LR]$/, (s) => (s === 'L' ? 'R' : 'L')))!);
/** The same posture in a mirror. */
export function mirrored(s: Solved): Solved {
  return {
    turn: TWIN.map((i) => { const q = s.turn[i]!; return new Quaternion(q.x, -q.y, -q.z, q.w); }),
    at: TWIN.map((i) => { const p = s.at[i]!; return new Vector3(-p.x, p.y, p.z); }),
  };
}
