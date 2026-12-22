import bonesJson from '../../data/bones.json';
import musclesJson from '../../data/muscles.json';
import regionsJson from '../../data/regions.json';
import { boneId } from './ids';
import type { Bone, Caution, Demo, Guide, Motion, Muscle, RedFlag, Region, Routine, Showing, Source, Technique, Video } from './schema';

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
  /** Hands and tools for the massage methods. */
  demos: readonly Demo[];
  /** The body itself for stretches and exercises. */
  motions: readonly Motion[];
}

/** How a method is shown: by hands on the body, or by the body itself. */
export const demoFor = (content: Content, techniqueId: string, muscleId: string): Showing | null =>
  content.demos.find((d) => d.techniqueId === techniqueId && (d.muscleIds?.includes(muscleId) ?? true)) ?? content.motions.find((m) => m.techniqueId === techniqueId) ?? null;
export const byBody = (shown: Showing | null): shown is Motion => shown !== null && 'base' in shown;

type Loader = () => Promise<unknown>;

/** Part of the first screen, so it is there at once. Empty in `--mode fixture`. */
export const routines: readonly Routine[] = Object.values(import.meta.glob('@content/routines.json', { import: 'default', eager: true }) as Record<string, Routine[]>).flat();

/** `@content` is `data/`, or the fixture folder in `--mode fixture`. A glob tolerates files that do not exist yet. */
const files = import.meta.glob('@content/content/*/*.json', { import: 'default' }) as Record<string, Loader>;
const videoFiles = import.meta.glob('@content/videos.json', { import: 'default' }) as Record<string, Loader>;
const demoFiles = import.meta.glob('@content/demos.json', { import: 'default' }) as Record<string, Loader>;
const motionFiles = import.meta.glob('@content/motions.json', { import: 'default' }) as Record<string, Loader>;
const list = async <T>(from: Record<string, Loader>): Promise<T[]> => (await Promise.all(Object.values(from).map((load) => load() as Promise<T[]>))).flat();

async function collect<T>(name: string, key: (item: T) => string): Promise<Map<string, T>> {
  const lists = await Promise.all(Object.entries(files).filter(([p]) => p.endsWith(`/${name}.json`)).map(([, load]) => load() as Promise<T[]>));
  return new Map(lists.flat().map((item) => [key(item), item]));
}

export async function loadContent(): Promise<Content> {
  const [guides, techniques, redFlags, cautions, sources, videos, demos, motions] = await Promise.all([
    collect<Guide>('guides', (g) => g.regionId),
    collect<Technique>('techniques', (t) => t.id),
    collect<RedFlag>('redflags', (r) => r.id),
    collect<Caution>('cautions', (c) => c.id),
    collect<Source>('sources', (s) => s.id),
    list<Video>(videoFiles),
    list<Demo>(demoFiles),
    list<Motion>(motionFiles),
  ]);
  return { guides, techniques, redFlags, cautions, sources, videos, demos, motions };
}
