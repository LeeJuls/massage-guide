/**
 * Writes the FAKE content and the FAKE body used by the end-to-end tests: `node tests/fixtures/build-fixtures.ts`.
 * Nothing here is medical advice, and `--mode fixture` is the only build that can load it.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptEncoder } from 'meshoptimizer';
import type { Bone, Guide, Muscle, PainType, RedFlag, Source, Technique, Video } from '../../src/domain/schema.ts';

const here = new URL('./', import.meta.url);
const repo = new URL('../../', import.meta.url);
const read = <T>(p: string): T => JSON.parse(readFileSync(new URL(p, repo), 'utf8')) as T;
const write = (p: string, data: unknown) => {
  const url = new URL(p, here);
  mkdirSync(new URL('./', url), { recursive: true });
  writeFileSync(url, JSON.stringify(data, null, 1) + '\n');
};

// ---------- content ----------
const soft: PainType[] = ['stiff', 'ache'];
const target = (muscleId: string, priority: number, role: 'local' | 'connected', painTypes: PainType[] = soft): Guide['targets'][number] => ({
  muscleId, priority, role, painTypes, mechanism: role === 'local' ? 'local' : 'kinetic-chain', grade: role === 'local' ? 'moderate' : 'limited',
  sourceIds: ['doi-fixture-1'], techniqueId: `fixture-${muscleId}`,
});
const guides: Guide[] = [
  { regionId: 'low-back', redFlagIds: ['fixture-doctor', 'fixture-urgent', 'fixture-emergency'], targets: [
    target('rectus-femoris', 3, 'connected'), target('lumbar-erectors', 1, 'local'), target('psoas-major', 2, 'connected'),
    target('biceps-femoris', 4, 'connected', ['stiff', 'ache', 'radiating']),
  ] },
  { regionId: 'calf', redFlagIds: ['fixture-doctor'], targets: [target('soleus', 1, 'local'), target('plantar-fascia', 2, 'connected')] },
];
const muscleIds = [...new Set(guides.flatMap((g) => g.targets.map((t) => t.muscleId)))];
const techniques: Technique[] = muscleIds.map((id, i) => ({
  id: `fixture-${id}`, kind: i % 2 ? 'stretch' : 'massage', muscleIds: [id], tool: i % 2 ? 'none' : 'ball', posture: 'sitting', stepCount: 3,
  durationSec: 10, sets: 2, timesPerDay: 1, pressure: i % 2 ? [0, 0] : [3, 5], grade: 'limited', sourceIds: ['doi-fixture-2'], cautionIds: ['fixture-caution'],
}));
const redflags: RedFlag[] = [{ id: 'fixture-emergency', level: 'emergency', sourceIds: [] }, { id: 'fixture-urgent', level: 'urgent', sourceIds: [] }, { id: 'fixture-doctor', level: 'doctor', sourceIds: [] }];
const source = (n: number): Source => ({
  id: `doi-fixture-${n}`, type: 'rct', title: `[FAKE] Fixture study number ${n}`, authors: 'Nobody N', year: 2000 + n, venue: 'Fixture Journal',
  url: `https://example.org/fixture-${n}`, finding: 'This record is a test fixture and found nothing.', checkedOn: '2026-01-01',
});
const video = (id: string, lang: Video['lang'], muscles: string[], embeddable = true): Video => ({
  youtubeId: id, lang, title: `[FAKE ${lang}] video ${id}`, channel: 'Fixture channel', publisherType: 'physio', muscleIds: muscles, regionIds: ['low-back'], embeddable, checkedOn: '2026-01-01',
});
write('data/content/lower/guides.json', guides);
write('data/content/lower/techniques.json', techniques);
write('data/content/lower/redflags.json', redflags);
write('data/content/lower/cautions.json', [{ id: 'fixture-caution' }]);
write('data/content/lower/sources.json', [source(1), source(2)]);
write('data/videos.json', (['en', 'ko', 'ja'] as const).flatMap((l) => [
  video(`${l}-fixture1`.padEnd(11, '0'), l, ['lumbar-erectors']), video(`${l}-fixture2`.padEnd(11, '0'), l, ['rectus-femoris']), video(`${l}-fixture3`.padEnd(11, '0'), l, ['psoas-major'], false),
]).concat({ ...video('ko-fixture4', 'ko', ['soleus']), regionIds: ['calf'] }));

const FAKE = { en: 'Fake test text', ko: '가짜 시험용 글', ja: '偽のテスト文' };
for (const [lang, fake] of Object.entries(FAKE)) {
  const s: Record<string, string> = {};
  const put = (key: string) => { s[key] = `[${fake}] ${key.split('.').slice(1).join(' ')}`; };
  for (const g of guides) { put(`guide.${g.regionId}.summary`); for (const t of g.targets) put(`guide.${g.regionId}.target.${t.muscleId}.why`); }
  for (const t of techniques) { for (const f of ['name', 'setup', 'feel', 'avoid']) put(`technique.${t.id}.${f}`); for (let i = 1; i <= t.stepCount; i++) put(`technique.${t.id}.step.${i}`); }
  for (const r of redflags) put(`redflag.${r.id}.text`);
  put('caution.fixture-caution.text');
  write(`locales/${lang}/content-lower.json`, s);
}

// ---------- body: one blob per muscle, roughly where the area is ----------
/** x (left side), y, z of each area's centre and the half-height of its blobs, in metres. */
const PLACE: Record<string, [number, number, number, number]> = {
  head: [0.05, 1.62, 0.04, 0.05], jaw: [0.05, 1.53, 0.05, 0.03], 'neck-front': [0.04, 1.44, 0.03, 0.05], 'neck-back': [0.03, 1.45, -0.05, 0.05],
  'shoulder-top': [0.1, 1.4, -0.03, 0.04], 'shoulder-front': [0.19, 1.34, 0.03, 0.06], 'shoulder-back': [0.14, 1.3, -0.09, 0.06], chest: [0.09, 1.25, 0.1, 0.07],
  'upper-back': [0.06, 1.3, -0.1, 0.07], 'mid-back': [0.06, 1.17, -0.1, 0.07], 'low-back': [0.05, 1.02, -0.08, 0.07], abdomen: [0.05, 1.05, 0.1, 0.1],
  'side-trunk': [0.14, 1.1, 0.02, 0.1], 'hip-front': [0.09, 0.93, 0.06, 0.06], buttock: [0.08, 0.88, -0.1, 0.07], 'hip-side': [0.16, 0.9, -0.01, 0.06],
  'thigh-front': [0.1, 0.67, 0.06, 0.16], 'thigh-inner': [0.04, 0.68, 0, 0.14], 'thigh-outer': [0.16, 0.68, 0, 0.16], 'thigh-back': [0.1, 0.67, -0.07, 0.16],
  knee: [0.1, 0.46, 0, 0.04], shin: [0.1, 0.28, 0.05, 0.13], 'lower-leg-outer': [0.14, 0.28, 0, 0.13], calf: [0.1, 0.3, -0.05, 0.12], foot: [0.1, 0.04, 0.08, 0.03],
  'upper-arm-front': [0.24, 1.18, 0.04, 0.1], 'upper-arm-back': [0.24, 1.18, -0.05, 0.1], 'forearm-inner': [0.28, 0.95, 0.04, 0.1], 'forearm-outer': [0.3, 0.95, -0.03, 0.1], hand: [0.31, 0.78, 0.02, 0.05],
};
const muscles = read<Muscle[]>('data/muscles.json');
const bones = read<Bone[]>('data/bones.json');
const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene('body');
const material = doc.createMaterial('fixture');

function blob(name: string, extras: Record<string, unknown>, [x, y, z]: number[], [rx, ry, rz]: number[]): void {
  const U = 10, V = 6;
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let v = 0; v <= V; v++) for (let u = 0; u <= U; u++) {
    const a = (u / U) * 2 * Math.PI, b = (v / V) * Math.PI;
    const n = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)] as const;
    pos.push(x! + n[0] * rx!, y! + n[1] * ry!, z! + n[2] * rz!);
    nor.push(...n);
    if (u < U && v < V) { const i = v * (U + 1) + u, j = i + U + 1; idx.push(i, i + 1, j, j, i + 1, j + 1); }
  }
  const accessor = (type: 'VEC3' | 'SCALAR', array: Float32Array | Uint16Array) => doc.createAccessor().setType(type).setArray(array as Float32Array<ArrayBuffer>).setBuffer(buffer);
  const prim = doc.createPrimitive().setAttribute('POSITION', accessor('VEC3', new Float32Array(pos))).setAttribute('NORMAL', accessor('VEC3', new Float32Array(nor))).setIndices(accessor('SCALAR', new Uint16Array(idx))).setMaterial(material);
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)).setExtras(extras));
}

for (const regionId of Object.keys(PLACE)) {
  const [x, y, z, half] = PLACE[regionId]!;
  const here = muscles.filter((m) => m.regionId === regionId);
  here.forEach((m, i) => {
    const row = y + ((i + 0.5) / here.length - 0.5) * half * 2;
    const deep = (m.layer - 1) * 0.02 * (z < 0 ? 1 : -1);
    for (const side of ['L', 'R'] as const) blob(`muscle__${m.id}__${side}`, { kind: 'muscle', id: m.id, side, regionId, layer: m.layer }, [side === 'L' ? x : -x, row, z + deep], [0.032, half / here.length + 0.012, 0.022]);
  });
}
bones.filter((b) => b.mesh.startsWith('Vertebra L')).forEach((b) => {
  const id = b.mesh.toLowerCase().replace(' ', '-');
  blob(`bone__${id}__C`, { kind: 'bone', id, side: 'C', regionId: b.regionId }, [0, 1.12 - Number(id.at(-1)) * 0.035, -0.09], [0.014, 0.015, 0.02]);
});
blob('context__bones', { kind: 'context' }, [0, 1.15, 0], [0.03, 0.3, 0.03]);

await MeshoptEncoder.ready;
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
mkdirSync(new URL('public/models/', here), { recursive: true });
const bytes = await new NodeIO().registerExtensions([EXTMeshoptCompression]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder }).writeBinary(doc);
writeFileSync(new URL('public/models/body.glb', here), bytes);
console.log(`fixtures written, body ${Math.round(bytes.length / 1024)} KB`);
