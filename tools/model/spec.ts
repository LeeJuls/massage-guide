/** What the GLB must contain, derived from the data files. Shared by pack and check. */
import { readFileSync } from 'node:fs';

export const root = new URL('../../', import.meta.url);

export const GLB_URL = new URL('public/models/body.glb', root);
export const MANIFEST_URL = new URL('public/models/body.manifest.json', root);
export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_TRIANGLES = 400_000;

export type Side = 'L' | 'R' | 'C';
export type NodeExtras = {
  kind: 'muscle' | 'bone' | 'context';
  id: string;
  side: Side;
  /** null for context nodes. */
  regionId: string | null;
  /** Muscle depth 1-3 from muscles.json; 0 for bones and context. */
  layer: number;
};

type MuscleRow = { id: string; regionId: string; layer: number; meshes: string[] };
type BoneRow = { mesh: string; regionId: string };

const read = <T>(name: string): T => JSON.parse(readFileSync(new URL(`data/${name}`, root), 'utf8')) as T;

export const muscles = read<MuscleRow[]>('muscles.json');
export const bones = read<BoneRow[]>('bones.json');

export const kebab = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const MIDLINE_MUSCLES = new Set(['diaphragm']);
const MIDLINE_BONES = /^(vertebra|atlas|axis|sacrum|coccyx|manubrium|body-of-sternum|mandible)/;

export const CONTEXT_REQUIRED = ['context__mannequin', 'context__bones'];
export const CONTEXT_OPTIONAL = ['context__soft'];

/** Every muscle and bone node that has to exist, by node name. */
export function expectedNodes(): Map<string, NodeExtras> {
  const out = new Map<string, NodeExtras>();
  for (const m of muscles) {
    for (const side of MIDLINE_MUSCLES.has(m.id) ? (['C'] as const) : (['L', 'R'] as const)) {
      out.set(`muscle__${m.id}__${side}`, { kind: 'muscle', id: m.id, side, regionId: m.regionId, layer: m.layer });
    }
  }
  for (const b of bones) {
    const id = kebab(b.mesh);
    for (const side of MIDLINE_BONES.test(id) ? (['C'] as const) : (['L', 'R'] as const)) {
      out.set(`bone__${id}__${side}`, { kind: 'bone', id, side, regionId: b.regionId, layer: 0 });
    }
  }
  return out;
}

export function contextExtras(name: string): NodeExtras {
  return { kind: 'context', id: name.slice('context__'.length), side: 'C', regionId: null, layer: 0 };
}
