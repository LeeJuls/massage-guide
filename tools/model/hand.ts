/**
 * Builds public/models/hand.glb: a plain, rigged arm for the massage demonstrations. No scan and no third-party mesh:
 * the shape is a smooth union of tapered capsules around the joints in `src/engine/demo/skeleton.ts`.
 *
 *   node tools/model/hand.ts
 *
 * One skinned mesh, triangles sorted from the fingertips to the shoulder, so the viewer can leave out the far end of the arm.
 */
import { statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { quantize } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { ELBOW, FINGER_LINE, FINGERS, JOINTS, SHOULDER_END, THUMB_LINE, type JointName } from '../../src/engine/demo/skeleton.ts';

type V3 = readonly [number, number, number];
const OUT = fileURLToPath(new URL('../../public/models/hand.glb', import.meta.url));
const CELL = 0.0017;
const LOW = [-0.066, -0.05, -0.47] as const;
const HIGH = [0.086, 0.056, 0.207] as const;
const TRIANGLES = 11000;
const ERROR = 0.0003;

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const smin = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

/** Distance to a capsule whose radius runs from `ra` to `rb`. After Inigo Quilez, "round cone". `flat` squeezes it along Y. */
function cone(a: V3, b: V3, ra: number, rb: number, flat = 1) {
  const ba = [b[0] - a[0], (b[1] - a[1]) / flat, b[2] - a[2]] as const;
  const l2 = ba[0] ** 2 + ba[1] ** 2 + ba[2] ** 2, rr = ra - rb, a2 = l2 - rr * rr, il2 = 1 / l2;
  return (x: number, y: number, z: number): number => {
    const px = x - a[0], py = (y - a[1]) / flat, pz = z - a[2];
    const t = px * ba[0] + py * ba[1] + pz * ba[2], zz = t - l2;
    const qx = px * l2 - ba[0] * t, qy = py * l2 - ba[1] * t, qz = pz * l2 - ba[2] * t;
    const x2 = qx * qx + qy * qy + qz * qz, y2 = t * t * l2, z2 = zz * zz * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    const d = Math.sign(zz) * a2 * z2 > k ? Math.sqrt(x2 + z2) * il2 - rb
      : Math.sign(t) * a2 * y2 < k ? Math.sqrt(x2 + y2) * il2 - ra
      : (Math.sqrt(x2 * a2 * il2) + t * rr) * il2 - ra;
    return d * Math.min(1, flat);
  };
}

interface Piece { bone: JointName; d: (x: number, y: number, z: number) => number }
const mm = (n: number) => n / 1000;

/** The palm: four long bones side by side, the ball of the thumb and the edge of the hand. */
const palm: Piece[] = [
  { bone: 'hand', d: cone([0.012, 0, 0.006], add(FINGER_LINE.index[0], [0, -0.002, -0.001]), mm(15.5), mm(11.4)) },
  { bone: 'hand', d: cone([0.002, 0.002, 0.006], add(FINGER_LINE.middle[0], [0, -0.003, -0.001]), mm(16), mm(11.8)) },
  { bone: 'hand', d: cone([-0.008, 0.001, 0.006], add(FINGER_LINE.ring[0], [0, -0.002, -0.001]), mm(15.5), mm(11)) },
  { bone: 'hand', d: cone([-0.015, -0.001, 0.008], add(FINGER_LINE.little[0], [0, -0.001, -0.001]), mm(15), mm(10)) },
  { bone: 'hand', d: cone([-0.021, -0.0075, 0.018], [-0.031, -0.007, 0.058], mm(12.5), mm(9.5)) },
];
const forearm: Piece[] = [
  { bone: 'forearm', d: cone([0.0125, 0, -0.002], [0.017, 0, -0.165], mm(17), mm(29.5)) },
  { bone: 'forearm', d: cone([-0.0125, 0, -0.002], [-0.014, 0, -0.17], mm(16.5), mm(29)) },
  { bone: 'forearm', d: cone([0.015, 0, -0.165], [0.012, 0, -0.25], mm(29.5), mm(27.5)) },
  { bone: 'forearm', d: cone([-0.014, 0, -0.17], [-0.013, 0, -0.25], mm(29), mm(26)) },
];
const upper: Piece[] = [
  { bone: 'upper', d: cone([0.008, 0, -0.262], SHOULDER_END, mm(29), mm(42)) },
  { bone: 'upper', d: cone([-0.01, 0, -0.262], SHOULDER_END, mm(28), mm(42)) },
];
/** The point of the elbow, which stands out once the arm is bent. */
const tip: Piece = { bone: 'forearm', d: cone([-0.004, -0.009, ELBOW[2] + 0.02], [-0.004, -0.0135, ELBOW[2] - 0.006], mm(19), mm(15.5)) };

const RADII = { index: [9.9, 8.7, 7.8, 6.7], middle: [10.1, 8.9, 8, 6.9], ring: [9.5, 8.3, 7.4, 6.4], little: [8.4, 7.2, 6.4, 5.6] } as const;
const fingers = FINGERS.map((f): Piece[] => {
  const line = FINGER_LINE[f], r = RADII[f];
  return ([1, 2, 3] as const).map((n) => ({ bone: `${f}${n}`, d: cone(line[n - 1]!, line[n]!, mm(r[n - 1]!), mm(r[n]!)) }));
});
/** Soft pads on the palm side of the fingertips. */
const pads = FINGERS.map((f): Piece => ({ bone: `${f}3`, d: cone(add(FINGER_LINE[f][2], [0, -0.0018, 0.006]), add(FINGER_LINE[f][3], [0, -0.0014, -0.001]), mm(RADII[f][3] * 0.98), mm(RADII[f][3] * 0.9)) }));
const [t0, t1, t2, t3] = THUMB_LINE;
const thumb: Piece[] = [
  { bone: 'thumb1', d: cone(add(t0, [-0.003, -0.001, -0.004]), t1, mm(14.5), mm(12)) },
  { bone: 'thumb2', d: cone(t1, t2, mm(11.8), mm(9.9)) },
  { bone: 'thumb3', d: cone(t2, t3, mm(9.9), mm(8)) },
  { bone: 'thumb3', d: cone(add(t2, [-0.001, -0.001, 0.006]), add(t3, [-0.0012, -0.0012, -0.002]), mm(9.4), mm(8.2)) },
];
/** The skin between thumb and index finger. It hangs between both, so it belongs half to each. */
const web = cone([0.03, -0.008, 0.044], [0.0245, -0.003, 0.068], mm(8.5), mm(7));

const union = (pieces: readonly Piece[], k: number, x: number, y: number, z: number) => pieces.reduce((d, p) => smin(d, p.d(x, y, z), k), 1);
function shape(x: number, y: number, z: number): number {
  let core = 1;
  if (z > -0.06) {
    core = smin(union(palm, 0.014, x, y, z), web(x, y, z), 0.012);
    core = smin(core, union(thumb, 0.006, x, y, z), 0.013);
  }
  if (z < 0.05) core = smin(core, union(forearm, 0.03, x, y, z), 0.022);
  if (z < -0.19) core = smin(smin(core, union(upper, 0.03, x, y, z), 0.03), tip.d(x, y, z), 0.016);
  if (z < 0.055) return core;
  let d = core;
  fingers.forEach((f, i) => { d = Math.min(d, smin(core, smin(union(f, 0.0045, x, y, z), pads[i]!.d(x, y, z), 0.004), 0.008)); });
  return d;
}

// ---------- surface nets ----------
const size = [0, 1, 2].map((k) => Math.ceil((HIGH[k]! - LOW[k]!) / CELL) + 1) as [number, number, number];
const [nx, ny, nz] = size;
const field = new Float32Array(nx * ny * nz);
const id = (i: number, j: number, k: number) => i + nx * (j + ny * k);
for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) field[id(i, j, k)] = shape(LOW[0] + i * CELL, LOW[1] + j * CELL, LOW[2] + k * CELL);

const vertexOf = new Int32Array(field.length).fill(-1);
const position: number[] = [];
for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
  let n = 0, sx = 0, sy = 0, sz = 0;
  const corner = (c: number) => field[id(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]!;
  for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) {
    if (a & bit) continue;
    const va = corner(a), vb = corner(a | bit);
    if (va < 0 === vb < 0) continue;
    const t = va / (va - vb);
    sx += (a & 1) + (bit === 1 ? t : 0); sy += ((a >> 1) & 1) + (bit === 2 ? t : 0); sz += (a >> 2) + (bit === 4 ? t : 0); n++;
  }
  if (!n) continue;
  vertexOf[id(i, j, k)] = position.length / 3;
  position.push(LOW[0] + (i + sx / n) * CELL, LOW[1] + (j + sy / n) * CELL, LOW[2] + (k + sz / n) * CELL);
}
const triangles: number[] = [];
const step = [1, nx, nx * ny] as const;
for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
  const here = id(i, j, k), inside = field[here]! < 0;
  for (const axis of [0, 1, 2] as const) {
    if (inside === field[here + step[axis]]! < 0) continue;
    const u = step[(axis + 1) % 3]!, v = step[(axis + 2) % 3]!;
    const [a, b, c, d] = [vertexOf[here]!, vertexOf[here - u]!, vertexOf[here - u - v]!, vertexOf[here - v]!];
    if (inside) triangles.push(a, b, c, a, c, d); else triangles.push(a, c, b, a, d, c);
  }
}

// Vertices are pulled onto the exact surface; the normal is the direction in which the distance grows.
const count = position.length / 3;
const normal = new Float32Array(count * 3);
for (let i = 0; i < count; i++) {
  const p: [number, number, number] = [position[i * 3]!, position[i * 3 + 1]!, position[i * 3 + 2]!];
  const e = 0.0006;
  let g = [0, 1, 0];
  for (let round = 0; round < 3; round++) {
    g = [shape(p[0] + e, p[1], p[2]) - shape(p[0] - e, p[1], p[2]), shape(p[0], p[1] + e, p[2]) - shape(p[0], p[1] - e, p[2]), shape(p[0], p[1], p[2] + e) - shape(p[0], p[1], p[2] - e)];
    const l = Math.hypot(...g) || 1;
    g = g.map((v) => v / l);
    if (round < 2) { const d = Math.max(-CELL / 2, Math.min(CELL / 2, shape(...p))); for (const k of [0, 1, 2] as const) p[k] -= g[k]! * d; }
  }
  position.splice(i * 3, 3, ...p);
  normal.set(g, i * 3);
}

// ---------- weights ----------
/** How quickly a joint hands over from one bone to the next. */
const BLEND = { finger: 0.0021, arm: 0.011 };
const boneIndex = new Map(JOINTS.map((j, i) => [j.name, i]));
const joints = new Uint8Array(count * 4), weights = new Float32Array(count * 4);
for (let i = 0; i < count; i++) {
  const [x, y, z] = [position[i * 3]!, position[i * 3 + 1]!, position[i * 3 + 2]!];
  const chains = [...fingers.map((f, n) => [...f, pads[n]!]), thumb];
  const nearest = chains.map((c) => Math.min(...c.map((p) => p.d(x, y, z))));
  const chain = chains[nearest.indexOf(Math.min(...nearest))]!;
  const far = new Map<JointName, number>();
  for (const p of [...palm, ...forearm, ...upper, tip, ...chain]) far.set(p.bone, Math.min(far.get(p.bone) ?? 1, p.d(x, y, z)));
  const w = web(x, y, z);
  if (w < 0.004) { far.set('hand', Math.min(far.get('hand')!, w)); if (far.has('thumb1')) far.set('thumb1', Math.min(far.get('thumb1')!, w)); }
  const low = Math.min(...far.values());
  const found = [...far].map(([bone, d]): [JointName, number] => [bone, Math.exp(-(d - low) / (z < -0.01 ? BLEND.arm : BLEND.finger))]).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = found.reduce((s, f) => s + f[1], 0);
  found.forEach(([bone, v], n) => { joints[i * 4 + n] = v / sum > 0.004 ? boneIndex.get(bone)! : 0; weights[i * 4 + n] = v / sum > 0.004 ? v / sum : 0; });
}

// ---------- simplify, sort, write ----------
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const points = new Float32Array(position);
const [kept] = MeshoptSimplifier.simplify(new Uint32Array(triangles), points, 3, TRIANGLES * 3, ERROR, ['ErrorAbsolute']);
const order = Array.from({ length: kept.length / 3 }, (_, t) => t).sort((a, b) => nearEnd(b) - nearEnd(a));
function nearEnd(t: number): number { return Math.max(points[kept[t * 3]! * 3 + 2]!, points[kept[t * 3 + 1]! * 3 + 2]!, points[kept[t * 3 + 2]! * 3 + 2]!); }
const map = new Map<number, number>();
const index = new Uint16Array(order.flatMap((t) => [0, 1, 2].map((c) => { const v = kept[t * 3 + c]!; if (!map.has(v)) map.set(v, map.size); return map.get(v)!; })));
if (map.size > 65535) throw new Error('too many vertices');
const pick = <T extends Float32Array<ArrayBuffer> | Uint8Array<ArrayBuffer>>(from: T, n: number, to: T): T => { for (const [a, b] of map) for (let c = 0; c < n; c++) to[b * n + c] = from[a * n + c]!; return to; };

const doc = new Document();
doc.getRoot().getAsset().generator = 'massage-guide tools/model/hand.ts';
const buffer = doc.createBuffer();
const make = (type: 'VEC3' | 'VEC4' | 'SCALAR' | 'MAT4', array: Float32Array<ArrayBuffer> | Uint8Array<ArrayBuffer> | Uint16Array<ArrayBuffer>) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
const primitive = doc.createPrimitive().setIndices(make('SCALAR', index))
  .setAttribute('POSITION', make('VEC3', pick(points, 3, new Float32Array(map.size * 3))))
  .setAttribute('NORMAL', make('VEC3', pick(normal, 3, new Float32Array(map.size * 3))))
  .setAttribute('JOINTS_0', make('VEC4', pick(joints, 4, new Uint8Array(map.size * 4))))
  .setAttribute('WEIGHTS_0', make('VEC4', pick(weights, 4, new Float32Array(map.size * 4))));
const skin = doc.createSkin('arm');
const nodes = new Map(JOINTS.map((j) => {
  const from = JOINTS.find((p) => p.name === j.parent)?.at ?? [0, 0, 0];
  return [j.name, doc.createNode(`joint__${j.name}`).setTranslation([j.at[0] - from[0], j.at[1] - from[1], j.at[2] - from[2]])];
}));
for (const j of JOINTS) { skin.addJoint(nodes.get(j.name)!); if (j.parent) nodes.get(j.parent)!.addChild(nodes.get(j.name)!); }
skin.setInverseBindMatrices(make('MAT4', new Float32Array(JOINTS.flatMap((j) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -j.at[0], -j.at[1], -j.at[2], 1]))));
const scene = doc.createScene('hand');
scene.addChild(nodes.get('hand')!).addChild(doc.createNode('demo__arm').setMesh(doc.createMesh('arm').addPrimitive(primitive)).setSkin(skin));
// Not the ready-made `meshopt` step: it would reorder the triangles.
await doc.transform(quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeWeight: 8 }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
writeFileSync(OUT, await io.writeBinary(doc));
console.log(`hand.glb: ${index.length / 3} triangles, ${map.size} vertices, ${(statSync(OUT).size / 1024).toFixed(0)} kB`);
