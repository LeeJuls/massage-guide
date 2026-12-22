/**
 * Validates every data file, every cross reference and every string key.
 * `--part=upper|lower` checks one content half (guides for the other half may be missing).
 * `--draft` reports missing guides and videos as warnings.
 */
import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { aliasKey, boneId } from '../../src/domain/ids.ts';
import * as S from '../../src/domain/schema.ts';
import { INDEX } from '../../src/engine/move/rig.ts';

const root = new URL('../../', import.meta.url);
const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith('--part='))?.slice(7);
const draft = args.includes('--draft') || only !== undefined;
const errors: string[] = [];
const warnings: string[] = [];

function load<T extends z.ZodType>(path: string, item: T, optional = false): z.infer<T>[] {
  const url = new URL(path, root);
  if (!existsSync(url)) {
    (optional ? warnings : errors).push(`${path}: missing`);
    return [];
  }
  const r = z.array(item).safeParse(JSON.parse(readFileSync(url, 'utf8')));
  if (r.success) return r.data;
  for (const i of r.error.issues) errors.push(`${path} [${i.path.join('.')}]: ${i.message}`);
  return [];
}

function index<T>(name: string, items: T[], key: (t: T) => string): Map<string, T> {
  const m = new Map<string, T>();
  for (const it of items) {
    const k = key(it);
    const prev = m.get(k);
    // The two content halves may share a source, caution or red flag, if it is identical.
    if (prev && JSON.stringify(prev) !== JSON.stringify(it)) errors.push(`${name}: conflicting duplicate "${k}"`);
    m.set(k, it);
  }
  return m;
}

const regions = index('regions', load('data/regions.json', S.Region), (r) => r.id);
const muscles = index('muscles', load('data/muscles.json', S.Muscle), (m) => m.id);
const bones = load('data/bones.json', S.Bone);
const parts = only ? [only] : ['upper', 'lower', 'work'];
// The standing stretches for work belong to no area and need no pain, so they bring no guides and no red flags.
const both = <T extends z.ZodType>(f: string, s: T) => parts.filter((p) => p !== 'work' || !['guides', 'redflags'].includes(f)).flatMap((p) => load(`data/content/${p}/${f}.json`, s, draft));
const guides = index('guides', both('guides', S.Guide), (g) => g.regionId);
const techniques = index('techniques', both('techniques', S.Technique), (t) => t.id);
const redFlags = index('redflags', both('redflags', S.RedFlag), (r) => r.id);
const cautions = index('cautions', both('cautions', S.Caution), (c) => c.id);
const sources = index('sources', both('sources', S.Source), (s) => s.id);
const demos = only ? [] : load('data/demos.json', S.Demo);
const motions = only ? [] : load('data/motions.json', S.Motion);
const routines = only ? [] : load('data/routines.json', S.Routine);
const videos = only ? [] : load('data/videos.json', S.Video, draft);

const keys = new Set<string>();
const need = (k: string) => keys.add(k);
const ref = (where: string, id: string, m: Map<string, unknown>, kind: string) => {
  if (!m.has(id)) errors.push(`${where}: unknown ${kind} "${id}"`);
};

for (const m of muscles.values()) { ref(`muscle ${m.id}`, m.regionId, regions, 'region'); need(`muscle.${m.id}.name`); need(`muscle.${m.id}.plain`); }
for (const b of bones) ref(`bone ${b.mesh}`, b.regionId, regions, 'region');
for (const r of regions.values()) {
  need(`region.${r.id}.name`);
  if (!guides.has(r.id)) (draft ? warnings : errors).push(`region ${r.id}: no guide`);
}
for (const g of guides.values()) {
  const w = `guide ${g.regionId}`;
  ref(w, g.regionId, regions, 'region');
  need(`guide.${g.regionId}.summary`);
  if (new Set(g.targets.map((t) => t.priority)).size !== g.targets.length) errors.push(`${w}: repeated priority`);
  if (new Set(g.targets.map((t) => t.muscleId)).size !== g.targets.length) errors.push(`${w}: repeated muscle`);
  if (!g.targets.some((t) => t.role === 'connected')) errors.push(`${w}: no connected target`);
  for (const p of ['stiff', 'ache'] as const) if (!g.targets.some((t) => t.painTypes.includes(p))) errors.push(`${w}: nothing for "${p}"`);
  for (const t of g.targets) {
    ref(w, t.muscleId, muscles, 'muscle'); ref(w, t.techniqueId, techniques, 'technique');
    for (const s of t.sourceIds) ref(w, s, sources, 'source');
    if (t.grade !== 'expert' && t.sourceIds.length === 0) errors.push(`${w} > ${t.muscleId}: grade "${t.grade}" needs a source`);
    const tech = techniques.get(t.techniqueId);
    if (tech && !tech.muscleIds.includes(t.muscleId)) errors.push(`${w} > ${t.muscleId}: technique ${tech.id} does not treat it`);
    need(`guide.${g.regionId}.target.${t.muscleId}.why`);
  }
  for (const f of g.redFlagIds) ref(w, f, redFlags, 'red flag');
}
for (const t of techniques.values()) {
  const w = `technique ${t.id}`;
  if (t.grade !== 'expert' && t.sourceIds.length === 0) errors.push(`${w}: grade "${t.grade}" needs a source`);
  for (const m of t.muscleIds) ref(w, m, muscles, 'muscle');
  for (const s of t.sourceIds) ref(w, s, sources, 'source');
  for (const c of t.cautionIds) ref(w, c, cautions, 'caution');
  if (t.pressure[0] > t.pressure[1]) errors.push(`${w}: pressure range is reversed`);
  for (const f of ['name', 'setup', 'feel', 'avoid']) need(`technique.${t.id}.${f}`);
  for (let i = 1; i <= t.stepCount; i++) need(`technique.${t.id}.step.${i}`);
}
// Every method a guide uses can be watched, on every muscle it is used for.
for (const d of demos) {
  const w = `demo ${d.techniqueId}`;
  ref(w, d.techniqueId, techniques, 'technique');
  const tech = techniques.get(d.techniqueId);
  for (const m of d.muscleIds ?? []) if (!tech?.muscleIds.includes(m)) errors.push(`${w}: the method does not treat "${m}"`);
  for (const c of d.clips) {
    if (tech) for (const n of c.steps) if (n > tech.stepCount) errors.push(`${w}: there is no step ${n}`);
    const tool = ['ball', 'roller', 'towel'].includes(c.actor) ? c.actor : 'hand';
    if (tech && tech.tool !== tool) errors.push(`${w}: shows ${c.actor}, but the method uses ${tech.tool}`);
    if (tool === 'hand' && !(c.toward && c.hand)) errors.push(`${w}: a hand needs "toward" and "hand"`);
  }
}
// Every stretch and exercise is performed by the body itself.
for (const m of motions) {
  const w = `motion ${m.techniqueId}`;
  ref(w, m.techniqueId, techniques, 'technique');
  const tech = techniques.get(m.techniqueId);
  if (tech?.kind === 'massage') errors.push(`${w}: a massage is shown by hands`);
  if (tech) for (const n of m.clips.flatMap((c) => c.steps)) if (n > tech.stepCount) errors.push(`${w}: there is no step ${n}`);
  const places = [m.base, ...m.clips.flatMap((c) => [c.from ?? {}, ...c.path])].flatMap((p) => [p.armL, p.armR, p.legL, p.legR]).flatMap((l) => (l && 'on' in l ? [l.on] : []));
  for (const b of [...places, ...(m.near ?? [])]) if (b !== 'floor' && !INDEX.has(b)) errors.push(`${w}: there is no bone "${b}"`);
}
for (const r of routines) {
  const w = `routine ${r.id}`;
  for (const s of r.sourceIds) ref(w, s, sources, 'source');
  for (const c of r.cautionIds) ref(w, c, cautions, 'caution');
  for (const f of ['name', 'lead', 'why', 'often']) need(`routine.${r.id}.${f}`);
  for (const { techniqueId } of r.moves) {
    ref(w, techniqueId, techniques, 'technique');
    const tech = techniques.get(techniqueId);
    if (tech && tech.posture !== 'standing') errors.push(`${w}: ${techniqueId} is not done standing`);
    if (motions.filter((m) => m.techniqueId === techniqueId).length !== 1) errors.push(`${w}: the body does not show ${techniqueId}`);
    // They are read once, on the overview, before the first move.
    for (const c of tech?.cautionIds ?? []) if (!r.cautionIds.includes(c)) errors.push(`${w}: does not name the caution "${c}" of ${techniqueId}`);
  }
}
for (const m of [...S.MOVES, ...S.ACTIONS]) need(`demo.move.${m}`);
if (!only) for (const g of guides.values()) for (const t of g.targets) {
  const n = demos.filter((d) => d.techniqueId === t.techniqueId && (d.muscleIds?.includes(t.muscleId) ?? true)).length + motions.filter((m) => m.techniqueId === t.techniqueId).length;
  if (n !== 1) errors.push(`guide ${g.regionId} > ${t.muscleId}: ${n} demos for ${t.techniqueId}, expected 1`);
}
for (const r of redFlags.values()) { need(`redflag.${r.id}.text`); for (const s of r.sourceIds) ref(`red flag ${r.id}`, s, sources, 'source'); }
for (const c of cautions.values()) need(`caution.${c.id}.text`);
for (const v of videos) {
  for (const m of v.muscleIds) ref(`video ${v.youtubeId}`, m, muscles, 'muscle');
  for (const r of v.regionIds) ref(`video ${v.youtubeId}`, r, regions, 'region');
}

// Strings: all three languages hold the same keys, the same placeholders and no blanks.
const FILES = ['ui', 'anatomy', 'content-upper', 'content-lower', 'content-work'];
const tables = Object.fromEntries(S.LANGS.map((lang) => {
  const all: Record<string, string> = {};
  for (const f of FILES) {
    if (only && f.startsWith('content-') && f !== `content-${only}`) continue;
    const url = new URL(`locales/${lang}/${f}.json`, root);
    if (!existsSync(url)) { (draft ? warnings : errors).push(`locales/${lang}/${f}.json: missing`); continue; }
    for (const [k, v] of Object.entries(JSON.parse(readFileSync(url, 'utf8')) as Record<string, unknown>)) {
      if (typeof v !== 'string' || !v.trim()) errors.push(`locales/${lang}/${f}.json: "${k}" is blank or not a string`);
      else if (k in all && all[k] !== v) errors.push(`locales/${lang}: "${k}" is defined twice`);
      else all[k] = v;
    }
  }
  return [lang, all];
})) as Record<S.Lang, Record<string, string>>;
// Search words: optional per item and language, so the languages may hold different keys, but every key names a real item.
const searchable = new Set([
  ...[...regions.keys()].map((id) => aliasKey('region', id)),
  ...[...muscles.keys()].map((id) => aliasKey('muscle', id)),
  ...bones.map((b) => aliasKey('bone', boneId(b.mesh))),
]);
for (const lang of S.LANGS) {
  const path = `locales/${lang}/search.json`;
  const url = new URL(path, root);
  if (!existsSync(url)) { errors.push(`${path}: missing`); continue; }
  for (const [k, v] of Object.entries(JSON.parse(readFileSync(url, 'utf8')) as Record<string, unknown>)) {
    if (!searchable.has(k)) errors.push(`${path}: "${k}" names no region, muscle or bone`);
    if (typeof v !== 'string' || v.split(',').some((word) => !word.trim())) errors.push(`${path}: "${k}" has a blank name or is not a string`);
  }
}
const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
const every = new Set(S.LANGS.flatMap((l) => Object.keys(tables[l])));
for (const k of new Set([...keys, ...every])) {
  const missing = S.LANGS.filter((l) => !(k in tables[l]));
  if (missing.length) (draft && missing.length === S.LANGS.length ? warnings : errors).push(`string "${k}": missing in ${missing.join(', ')}`);
  else if (new Set(S.LANGS.map((l) => slots(tables[l][k]!))).size > 1) errors.push(`string "${k}": placeholders differ`);
}

const show = (t: string, l: string[]) => { if (l.length) console.log(`\n${t} (${l.length})\n` + l.slice(0, 60).map((x) => '  ' + x).join('\n') + (l.length > 60 ? `\n  … ${l.length - 60} more` : '')); };
show('WARNINGS', warnings);
show('ERRORS', errors);
console.log(`\nregions ${regions.size}, muscles ${muscles.size}, guides ${guides.size}, techniques ${techniques.size}, sources ${sources.size}, videos ${videos.length}, demos ${demos.length}, motions ${motions.length}, routines ${routines.length}, strings ${every.size}`);
process.exit(errors.length ? 1 : 0);
