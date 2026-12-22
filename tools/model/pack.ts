/**
 * Stage 3: simplify, name, and compress the sculpted model into public/models/.
 *
 *   node tools/model/pack.ts <sculpt.glb>
 */
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import {
  CONTEXT_OPTIONAL, CONTEXT_REQUIRED, GLB_URL, MANIFEST_URL, MAX_TRIANGLES,
  contextExtras, expectedNodes, root, type NodeExtras,
} from './spec.ts';

const input = process.argv[2];
if (!input) throw new Error('usage: node tools/model/pack.ts <sculpt.glb>');

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

type Part = { name: string; extras: NodeExtras; position: Float32Array; normal: Float32Array; indices: Uint32Array };

const source = await io.read(input);
const expected = expectedNodes();
const context = new Set([...CONTEXT_REQUIRED, ...CONTEXT_OPTIONAL]);
const parts: Part[] = [];

for (const node of source.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const name = node.getName();
  const extras = expected.get(name) ?? (context.has(name) ? contextExtras(name) : undefined);
  if (!extras) throw new Error(`unexpected node ${name}`);
  const primitives = mesh.listPrimitives();
  const primitive = primitives[0];
  if (primitives.length !== 1 || !primitive) throw new Error(`${name}: expected one primitive`);
  const position = primitive.getAttribute('POSITION')?.getArray();
  const normal = primitive.getAttribute('NORMAL')?.getArray();
  const indices = primitive.getIndices()?.getArray();
  if (!position || !normal || !indices) throw new Error(`${name}: missing geometry`);
  parts.push({
    name, extras,
    position: new Float32Array(position), normal: new Float32Array(normal), indices: new Uint32Array(indices),
  });
}

/** Allowed surface error in metres and the triangle floor, by what the mesh is. */
function budget(part: Part): { error: number; floor: number } {
  // The head and hands must stay round, so the shell gets a fixed share: the floor decides, not the bound.
  if (part.name === 'context__mannequin') return { error: 0.0015, floor: 60_000 };
  if (part.extras.kind === 'muscle') return { error: 0.0004, floor: 320 };
  if (part.name === 'context__soft') return { error: 0.0014, floor: 2_000 };
  if (part.name === 'context__bones') return { error: 0.0022, floor: 9_000 };
  return { error: 0.0012, floor: 120 };
}

function simplify(part: Part, scale: number): Part {
  const { error, floor } = budget(part);
  const target = Math.min(part.indices.length, floor * 3);
  const shell = part.name === 'context__mannequin';
  // Even triangles keep the big smooth shell from looking faceted; on muscles they would cost too many.
  const [indices] = MeshoptSimplifier.simplify(part.indices, part.position, 3, target, shell ? error : error * scale,
    shell ? ['ErrorAbsolute', 'Regularize'] : ['ErrorAbsolute']);
  const [remap, count] = MeshoptSimplifier.compactMesh(indices);
  const position = new Float32Array(count * 3);
  for (let old = 0; old < remap.length; old++) {
    const next = remap[old]!;
    if (next !== 0xffffffff) position.set(part.position.subarray(old * 3, old * 3 + 3), next * 3);
  }
  return { ...part, indices, position, normal: normals(position, indices) };
}

/** Area-weighted vertex normals of the simplified surface; the dense ones no longer fit it. */
function normals(position: Float32Array, indices: Uint32Array): Float32Array {
  const out = new Float32Array(position.length);
  const at = (i: number) => position[i]!;
  for (let f = 0; f < indices.length; f += 3) {
    const [a, b, c] = [indices[f]! * 3, indices[f + 1]! * 3, indices[f + 2]! * 3];
    const [ux, uy, uz] = [at(b) - at(a), at(b + 1) - at(a + 1), at(b + 2) - at(a + 2)];
    const [vx, vy, vz] = [at(c) - at(a), at(c + 1) - at(a + 1), at(c + 2) - at(a + 2)];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const corner of [a, b, c]) for (let k = 0; k < 3; k++) out[corner + k]! += n[k]!;
  }
  for (let v = 0; v < out.length; v += 3) {
    const length = Math.hypot(out[v]!, out[v + 1]!, out[v + 2]!) || 1;
    for (let k = 0; k < 3; k++) out[v + k]! /= length;
  }
  return out;
}

// Loosen every error bound together until the whole model fits the triangle budget.
let scale = 1;
let simplified = parts.map((p) => simplify(p, scale));
const triangles = () => simplified.reduce((sum, p) => sum + p.indices.length / 3, 0);
while (triangles() > MAX_TRIANGLES * 0.98 && scale < 8) {
  scale *= 1.12;
  simplified = parts.map((p) => simplify(p, scale));
}

const document = new Document();
const buffer = document.createBuffer();
const scene = document.createScene('body');
document.getRoot().setDefaultScene(scene);
const GREY: [number, number, number, number] = [0.53, 0.53, 0.54, 1];
const material = (name: string) =>
  document.createMaterial(name).setBaseColorFactor(GREY).setMetallicFactor(0).setRoughnessFactor(0.75);
const materials = { muscle: material('muscle'), bone: material('bone'), context: material('context') };

simplified.sort((a, b) => a.name.localeCompare(b.name));
for (const part of simplified) {
  const attribute = (type: 'VEC3' | 'SCALAR', array: Float32Array | Uint32Array | Uint16Array) =>
    document.createAccessor().setType(type).setArray(array.slice()).setBuffer(buffer);
  const small = part.position.length / 3 < 65535;
  const primitive = document.createPrimitive()
    .setAttribute('POSITION', attribute('VEC3', part.position))
    .setAttribute('NORMAL', attribute('VEC3', part.normal))
    .setIndices(attribute('SCALAR', small ? new Uint16Array(part.indices) : part.indices))
    .setMaterial(materials[part.extras.kind]);
  const mesh = document.createMesh(part.name).addPrimitive(primitive);
  scene.addChild(document.createNode(part.name).setMesh(mesh).setExtras({ ...part.extras }));
}
document.getRoot().getAsset().copyright =
  'Adapted from Z-Anatomy (CC BY-SA 4.0), based on BodyParts3D (c) DBCLS (CC BY 4.0). This model: CC BY-SA 4.0.';

await document.transform(meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 14, quantizeNormal: 10 }));

mkdirSync(new URL('public/models/', root), { recursive: true });
await io.write(fileURLToPath(GLB_URL), document);

const bytes = statSync(GLB_URL).size;
const count = (kind: NodeExtras['kind']) => simplified.filter((p) => p.extras.kind === kind).length;
const manifest = {
  file: 'body.glb',
  license: 'CC BY-SA 4.0',
  attribution: 'Z-Anatomy (CC BY-SA 4.0); BodyParts3D, (c) The Database Center for Life Science (CC BY 4.0)',
  bytes,
  triangles: triangles(),
  nodeCounts: { muscle: count('muscle'), bone: count('bone'), context: count('context') },
  nodes: simplified.map((p) => ({ name: p.name, ...p.extras, triangles: p.indices.length / 3 })),
};
writeFileSync(MANIFEST_URL, `${JSON.stringify(manifest, null, 1)}\n`);
console.log(`PACK ${(bytes / 1e6).toFixed(2)} MB, ${manifest.triangles} triangles, error scale ${scale.toFixed(2)}`,
  manifest.nodeCounts);
