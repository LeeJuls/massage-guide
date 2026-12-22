import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Demo, Technique } from '../../src/domain/schema';
import { MOVES } from '../../src/domain/schema';
import { moment, ROUND, showFor } from '../../src/engine/demo/motion';
import { JOINTS } from '../../src/engine/demo/skeleton';

const root = new URL('../../', import.meta.url);
const json = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, root), 'utf8')) as T;
const demos = json<Demo[]>('data/demos.json');
const techniques = new Map(['upper', 'lower'].flatMap((p) => json<Technique[]>(`data/content/${p}/techniques.json`)).map((t) => [t.id, t]));
type P = [number, number, number];
const gap = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

async function glb(path: string) {
  await MeshoptDecoder.ready;
  return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).readBinary(new Uint8Array(readFileSync(new URL(path, root))));
}

describe('where the demonstrations touch', () => {
  const muscles = new Map<string, P[]>();
  beforeAll(async () => {
    for (const node of (await glb('public/models/body.glb')).getRoot().listNodes()) {
      const id = /^muscle__(.+)__[LC]$/.exec(node.getName())?.[1];
      if (!id) continue;
      const m = node.getWorldMatrix(), points: P[] = [];
      for (const p of node.getMesh()?.listPrimitives() ?? []) {
        const a = p.getAttribute('POSITION')!, v: number[] = [];
        for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); points.push([0, 1, 2].map((k) => m[k]! * v[0]! + m[4 + k]! * v[1]! + m[8 + k]! * v[2]! + m[12 + k]!) as P); }
      }
      muscles.set(id, points);
    }
  });

  it('stays on the muscles of the method', () => {
    const far: string[] = [];
    for (const d of demos) {
      const points = (d.muscleIds ?? techniques.get(d.techniqueId)!.muscleIds).flatMap((id) => muscles.get(id) ?? []);
      expect(points.length, d.techniqueId).toBeGreaterThan(0);
      for (const c of d.clips) for (const p of c.path) {
        const near = Math.min(...points.map((q) => gap(p, q)));
        if (near > 0.035) far.push(`${d.techniqueId} step ${c.steps}: ${(near * 100).toFixed(1)} cm away`);
      }
    }
    expect(far).toEqual([]);
  });

  it('keeps every ball on the back beside the spine, never on it', () => {
    for (const d of demos.filter((x) => ['l-back-ball-wall', 'u-wall-ball-upper-back'].includes(x.techniqueId)))
      for (const c of d.clips) for (const [x] of c.path) expect(x).toBeGreaterThanOrEqual(0.032);
  });

  it('keeps hands and rollers off the hollow of the knee, the kneecap and the groin', () => {
    for (const d of demos.filter((x) => /^l-(calf|shin|front-thigh|hamstring|outer-thigh)/.test(x.techniqueId)))
      for (const c of d.clips) for (const [, y] of c.path) expect(y < 0.39 || (y > 0.47 && y < 0.83), `${d.techniqueId} at ${y}`).toBe(true);
  });
});

describe('the arm', () => {
  it('carries exactly the joints that the poses move', async () => {
    const doc = await glb('public/models/hand.glb');
    const skin = doc.getRoot().listSkins()[0]!;
    expect(skin.listJoints().map((n) => n.getName()).sort()).toEqual(JOINTS.map((j) => `joint__${j.name}`).sort());
  });
});

describe('the movements', () => {
  it.each(MOVES)('%s starts on the skin and never jumps', (move) => {
    const first = moment(move, 0);
    expect(first.lift).toBeLessThan(0.002);
    let last = first;
    // Long enough for the slowest pattern to come round.
    for (let t = 0; t < ROUND[move] * 14; t += 1 / 120) {
      const m = moment(move, t);
      for (const v of [m.along, m.close]) { expect(v).toBeGreaterThanOrEqual(-1e-9); expect(v).toBeLessThanOrEqual(1 + 1e-9); }
      expect(m.press).toBeLessThanOrEqual(1);
      expect(Math.abs(m.along - last.along)).toBeLessThan(0.05);
      expect(Math.abs(m.lift - last.lift)).toBeLessThan(0.006);
      expect(Math.abs(m.press - last.press)).toBeLessThan(0.35);
      last = m;
    }
  });
  it('glides under pressure one way and returns in the air', () => {
    for (let t = 0; t < ROUND.glide; t += 0.02) {
      const back = moment('glide', t + 0.02).along < moment('glide', t).along - 1e-6;
      if (back) expect(moment('glide', t + 0.02).lift).toBeGreaterThan(0.001);
    }
  });
  it('shows each movement for whole rounds', () => { for (const m of MOVES) { const n = showFor(m) / ROUND[m]; expect(n).toBeGreaterThanOrEqual(1 - 1e-9); expect(n).toBeCloseTo(Math.round(n), 6); } });
});
