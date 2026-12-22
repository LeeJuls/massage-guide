import bonesJson from '../../data/bones.json';
import musclesJson from '../../data/muscles.json';
import regionsJson from '../../data/regions.json';
import { boneId } from './ids';
import type { Bone, Caution, Demo, Guide, Muscle, RedFlag, Region, Source, Technique, Video } from './schema';

// The JSON is checked by `npm run validate` before every build, so it is not parsed again in the browser.
export const regions = regionsJson as Region[];
export const muscles = musclesJson as Muscle[];
export const bones = bonesJson as Bone[];

export const regionById: ReadonlyMap<string, Region> = new Map(regions.map((r) => [r.id, r]));
export const muscleById: ReadonlyMap<string, Muscle> = new Map(muscles.map((m) => [m.id, m]));

export const boneById: ReadonlyMap<string, Bone> = new Map(bones.map((b) => [boneId(b.mesh), b]));

export interface Content {
  guides: ReadonlyMap<string, Guide>;
  techniques: ReadonlyMap<string, Technique>;
  redFlags: ReadonlyMap<string, RedFlag>;
  cautions: ReadonlyMap<string, Caution>;
  sources: ReadonlyMap<string, Source>;
  videos: readonly Video[];
  demos: readonly Demo[];
}

/** How a method is shown on the body, if it can be shown: only hands and tools move there, not the body itself. */
export const demoFor = (content: Content, techniqueId: string, muscleId: string): Demo | null =>
  content.demos.find((d) => d.techniqueId === techniqueId && (d.muscleIds?.includes(muscleId) ?? true)) ?? null;

type Loader = () => Promise<unknown>;

/** `@content` is `data/`, or the fixture folder in `--mode fixture`. A glob tolerates files that do not exist yet. */
const files = import.meta.glob('@content/content/*/*.json', { import: 'default' }) as Record<string, Loader>;
const videoFiles = import.meta.glob('@content/videos.json', { import: 'default' }) as Record<string, Loader>;
const demoFiles = import.meta.glob('@content/demos.json', { import: 'default' }) as Record<string, Loader>;
const list = async <T>(from: Record<string, Loader>): Promise<T[]> => (await Promise.all(Object.values(from).map((load) => load() as Promise<T[]>))).flat();

async function collect<T>(name: string, key: (item: T) => string): Promise<Map<string, T>> {
  const lists = await Promise.all(Object.entries(files).filter(([p]) => p.endsWith(`/${name}.json`)).map(([, load]) => load() as Promise<T[]>));
  return new Map(lists.flat().map((item) => [key(item), item]));
}

export async function loadContent(): Promise<Content> {
  const [guides, techniques, redFlags, cautions, sources, videos, demos] = await Promise.all([
    collect<Guide>('guides', (g) => g.regionId),
    collect<Technique>('techniques', (t) => t.id),
    collect<RedFlag>('redflags', (r) => r.id),
    collect<Caution>('cautions', (c) => c.id),
    collect<Source>('sources', (s) => s.id),
    list<Video>(videoFiles),
    list<Demo>(demoFiles),
  ]);
  return { guides, techniques, redFlags, cautions, sources, videos, demos };
}
