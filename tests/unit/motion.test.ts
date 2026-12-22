import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ACTIONS, Motion, type Reach } from '../../src/domain/schema';
import { between, mirrored, pointOn, solve, TOUCH, type Solved } from '../../src/engine/move/posture';
import { BONES, INDEX, shares } from '../../src/engine/move/rig';
import { howFar, roundOf, shownFor } from '../../src/engine/move/timing';

const motions = (JSON.parse(readFileSync(new URL('../../data/motions.json', import.meta.url), 'utf8')) as unknown[]).map((m) => Motion.parse(m));
type Posture = Motion['base'];
const stopsOf = (m: Motion, c: Motion['clips'][number]): Posture[] => { const start = { ...m.base, ...c.from }; return [start, ...c.path.map((p) => ({ ...start, ...p }))]; };
const each = <T>(f: (m: Motion, p: Posture, s: Solved, where: string) => T[]): T[] =>
  motions.flatMap((m) => m.clips.flatMap((c, i) => stopsOf(m, c).flatMap((p, k) => f(m, p, solve(p, p, 1), `${m.techniqueId} clip ${i} stop ${k}`))));
const LIMBS = [['arm', 'hand'], ['leg', 'foot']] as const;
const SIDES = ['L', 'R'] as const;

describe('the postures', () => {
  it('puts hands and feet where they belong', () => {
    const far = each((_, p, s, where) => LIMBS.flatMap(([kind, end]) => SIDES.flatMap((side) => {
      const limb = p[`${kind}${side}`];
      if (!limb || !('on' in limb)) return [];
      const { on, at, by = 'palm' } = limb as Reach;
      const [x, y, z] = TOUCH[kind][by];
      const gap = pointOn(s, end + side, [side === 'R' ? -x : x, y, z]).distanceTo(on === 'floor' ? new Vector3(...at) : pointOn(s, on, at));
      return gap > 0.035 ? [`${where}: ${kind}${side} misses by ${(gap * 100).toFixed(1)} cm`] : [];
    })));
    expect(far).toEqual([]);
  });
  it('keeps every joint, heel and toe above the floor', () => {
    const low = each((_, __, s, where) => [
      ...BONES.flatMap((b, i) => (s.at[i]!.y < (/^(shin|fore|upper|thigh|spine|head)/.test(b.name) ? 0.03 : 0) ? [`${where}: ${b.name} at ${s.at[i]!.y.toFixed(3)}`] : [])),
      ...SIDES.flatMap((side) => ([[0.077, 0.012, -0.085], [0.1, 0.012, 0.13]] as const).flatMap(([x, y, z]) => (pointOn(s, `foot${side}`, [side === 'L' ? x : -x, y, z]).y < -0.02 ? [`${where}: foot${side}`] : []))),
    ]);
    expect(low).toEqual([]);
  });
  it('never bends a wrist, an elbow or a knee further than a person can', () => {
    const line = (s: Solved, a: string, b: string) => s.at[INDEX.get(b)!]!.clone().sub(s.at[INDEX.get(a)!]!).normalize();
    const deg = (a: Vector3, b: Vector3) => (a.angleTo(b) * 180) / Math.PI;
    const odd = each((_, __, s, where) => SIDES.flatMap((side) => {
      const found = { wrist: deg(line(s, `fore${side}`, `hand${side}`), line(s, `hand${side}`, `middle1${side}`)), elbow: deg(line(s, `roll${side}`, `fore${side}`), line(s, `fore${side}`, `hand${side}`)), knee: deg(line(s, `spin${side}`, `shin${side}`), line(s, `shin${side}`, `foot${side}`)) };
      return [found.wrist > 95, found.elbow > 155, found.knee > 162].some(Boolean) ? [`${where}${side}: ${JSON.stringify(found)}`] : [];
    }));
    expect(odd).toEqual([]);
  });
  it('mirrors to the other side and back', () => {
    const p = motions[2]!.base, s = solve(p, p, 1), twice = mirrored(mirrored(s));
    s.at.forEach((v, i) => expect(v.distanceTo(twice.at[i]!)).toBeLessThan(1e-9));
    expect(mirrored(s).at[INDEX.get('handR')!]!.x).toBeCloseTo(-s.at[INDEX.get('handL')!]!.x, 9);
  });
});

describe('the movement', () => {
  it('uses only actions that have a name', () => { for (const m of motions) for (const c of m.clips) expect(ACTIONS).toContain(c.move); });
  it('flows without a jump, in slow and whole rounds', () => {
    const fast: string[] = [];
    for (const m of motions) for (const c of m.clips) {
      const stops = stopsOf(m, c), round = roundOf(c);
      expect(shownFor(c) / round).toBeCloseTo(Math.round(shownFor(c) / round), 6);
      let last: Solved | null = null;
      for (let t = 0; t <= round; t += 1 / 30) {
        const { from, to, k } = howFar(c, t % round);
        const s = solve(stops[from]!, stops[to]!, k);
        // 1.5 metres in a second is as fast as a calm arm gets.
        if (last) { const step = Math.max(...s.at.map((v, i) => v.distanceTo(last!.at[i]!))); if (step > 0.05) fast.push(`${m.techniqueId} ${c.move} at ${t.toFixed(2)}: ${(step * 100).toFixed(1)} cm`); }
        last = s;
      }
    }
    expect(fast).toEqual([]);
  });
  it('changes from one posture to another along the joints', () => {
    const [a, b] = [motions[0]!, motions.at(-1)!].map((m) => solve(m.base, m.base, 1)) as [Solved, Solved];
    const arm = (s: Solved) => s.at[INDEX.get('foreL')!]!.distanceTo(s.at[INDEX.get('handL')!]!);
    for (const k of [0.2, 0.5, 0.8]) expect(arm(between(a, b, k))).toBeCloseTo(arm(a), 6);
  });
});

describe('the shares of the bones', () => {
  const at = (x: number, y: number, z: number) => { const i = [0, 0, 0, 0], w = [0, 0, 0, 0]; shares(x, y, z, i, w, 0); return i.map((b, k) => [BONES[b]!.name, w[k]!] as const).filter(([, v]) => v > 0); };
  it('add up, and are the same on both sides', () => {
    for (let n = 0; n < 4000; n++) {
      const r = (k: number) => Math.abs(Math.sin(n * 12.9898 + k * 78.233) * 43758.5453) % 1;
      const [x, y, z] = [r(1) * 0.33 + 1e-4, r(2) * 1.7, r(3) * 0.25 - 0.12];
      const l = at(x, y, z), other = new Map(at(-x, y, z));
      expect(l.reduce((sum, [, w]) => sum + w, 0)).toBeCloseTo(1, 6);
      for (const [name, w] of l) expect(other.get(name.replace(/[LR]$/, (s) => (s === 'L' ? 'R' : 'L'))) ?? 0, `${name} at ${x} ${y} ${z}`).toBeCloseTo(w, 6);
    }
  });
  it.each([['the side of the head stays with the head', [0.075, 1.62, 0], 'head'], ['the hand does not follow the thigh beside it', [0.235, 0.78, 0.04], 'little1L'], ['the thigh does not follow the hand', [0.15, 0.6, 0], 'spinL'], ['the flank stays with the trunk', [0.15, 1.08, 0], 'spine2']] as const)('%s', (_, [x, y, z], bone) => {
    const best = [...at(x, y, z)].sort((a, b) => b[1] - a[1])[0]!;
    expect(best[0]).toBe(bone);
  });
});
