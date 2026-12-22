/**
 * Verifies public/models/body.glb against the GLB contract. Exit code 1 on failure.
 *
 *   node tools/model/check-model.ts [path/to/body.glb]
 */
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import {
  CONTEXT_OPTIONAL, CONTEXT_REQUIRED, GLB_URL, MAX_BYTES, MAX_TRIANGLES, contextExtras, expectedNodes,
} from './spec.ts';

const path = process.argv[2] ?? fileURLToPath(GLB_URL);
const failures: string[] = [];
const fail = (message: string) => failures.push(message);

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const bytes = statSync(path).size;
if (bytes >= MAX_BYTES) fail(`file is ${(bytes / 1e6).toFixed(2)} MB, limit ${MAX_BYTES / 1024 / 1024} MiB`);

const raw = readFileSync(path);
const json = JSON.parse(raw.subarray(20, 20 + raw.readUInt32LE(12)).toString('utf8')) as {
  extensionsRequired?: string[];
  images?: unknown[];
  [key: string]: unknown;
};
if (!json.extensionsRequired?.includes('EXT_meshopt_compression')) fail('EXT_meshopt_compression is not used');
if (json.images?.length) fail('the model must not carry images');
// Source descriptions and links must not survive: extras are allowed on nodes only.
for (const key of ['asset', 'scenes', 'meshes', 'materials', 'accessors']) {
  if (JSON.stringify(json[key] ?? null).includes('"extras"')) fail(`stray extras under ${key}`);
}

const document = await io.read(path);
const expected = expectedNodes();
const allowedContext = new Set([...CONTEXT_REQUIRED, ...CONTEXT_OPTIONAL]);

type Box = { min: [number, number, number]; max: [number, number, number]; mean: [number, number, number] };
const boxes = new Map<string, Box>();
let triangles = 0;
let top = -Infinity;
let bottom = Infinity;

for (const node of document.getRoot().listNodes()) {
  const mesh = node.getMesh();
  const name = node.getName();
  if (!mesh) {
    fail(`node without a mesh: ${name}`);
    continue;
  }
  if (boxes.has(name)) fail(`duplicate node ${name}`);
  if (!/^[A-Za-z0-9_-]+$/.test(name)) fail(`node name has characters three.js strips: ${name}`);

  const want = expected.get(name) ?? (allowedContext.has(name) ? contextExtras(name) : undefined);
  if (!want) fail(`unexpected node ${name}`);
  else {
    const have = node.getExtras();
    const same = Object.keys(have).length === Object.keys(want).length &&
      Object.entries(want).every(([k, v]) => have[k] === v);
    if (!same) fail(`${name}: extras ${JSON.stringify(have)} != ${JSON.stringify(want)}`);
  }

  const matrix = node.getWorldMatrix();
  const box: Box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], mean: [0, 0, 0] };
  let vertices = 0;
  for (const primitive of mesh.listPrimitives()) {
    const position = primitive.getAttribute('POSITION');
    const indices = primitive.getIndices();
    if (!position || !indices || !primitive.getAttribute('NORMAL')) {
      fail(`${name}: missing positions, normals or indices`);
      continue;
    }
    triangles += indices.getCount() / 3;
    const p: number[] = [0, 0, 0];
    for (let i = 0; i < position.getCount(); i++) {
      position.getElement(i, p);
      for (const axis of [0, 1, 2] as const) {
        const value = matrix[axis]! * p[0]! + matrix[4 + axis]! * p[1]! + matrix[8 + axis]! * p[2]! + matrix[12 + axis]!;
        box.min[axis] = Math.min(box.min[axis], value);
        box.max[axis] = Math.max(box.max[axis], value);
        box.mean[axis] += value;
      }
      vertices++;
    }
  }
  if (!vertices) fail(`${name}: empty mesh`);
  for (const axis of [0, 1, 2] as const) box.mean[axis] /= Math.max(vertices, 1);
  boxes.set(name, box);
  top = Math.max(top, box.max[1]);
  bottom = Math.min(bottom, box.min[1]);
}

for (const name of [...expected.keys(), ...CONTEXT_REQUIRED]) if (!boxes.has(name)) fail(`missing node ${name}`);

// Left and right are the body's own sides: facing +Z with Y up, the body's left is +X.
for (const [name, box] of boxes) {
  const side = name.startsWith('context__') ? null : name.slice(-1);
  const centre = (box.min[0] + box.max[0]) / 2;
  if (side === 'L' && !(centre > 0.004 && box.mean[0] > 0)) fail(`${name} is not on the body's left (x=${centre.toFixed(3)})`);
  if (side === 'R' && !(centre < -0.004 && box.mean[0] < 0)) fail(`${name} is not on the body's right (x=${centre.toFixed(3)})`);
  if (side === 'C' && Math.abs(centre) > 0.02) fail(`${name} is marked midline but sits at x=${centre.toFixed(3)}`);
}

// Facing +Z, checked from anatomy rather than from the export settings.
const z = (name: string) => boxes.get(name)?.mean[2] ?? NaN;
const inFront = (front: string, behind: string) => {
  if (!(z(front) > z(behind))) fail(`${front} should be in front of ${behind}: the body does not face +Z`);
};
inFront('muscle__pectoralis-major__L', 'muscle__latissimus-dorsi__L');
inFront('muscle__rectus-femoris__R', 'muscle__semitendinosus__R');
inFront('muscle__tibialis-anterior__L', 'muscle__gastrocnemius__L');
inFront('bone__body-of-sternum__C', 'bone__vertebra-t6__C');
inFront('muscle__plantar-fascia__L', 'bone__calcaneus__L');

const height = top - bottom;
if (height < 1.6 || height > 1.9) fail(`height ${height.toFixed(3)} m is outside 1.6-1.9`);
if (Math.abs(bottom) > 0.005) fail(`feet are at y=${bottom.toFixed(4)}, expected 0`);
if (triangles > MAX_TRIANGLES) fail(`${triangles} triangles, limit ${MAX_TRIANGLES}`);

if (failures.length) {
  console.error(`check-model: ${failures.length} failure(s)\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log(`check-model: ok. ${(bytes / 1e6).toFixed(2)} MB, ${triangles} triangles, ${boxes.size} nodes, ` +
  `height ${height.toFixed(3)} m`);
