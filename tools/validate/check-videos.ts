/**
 * Re-checks every entry in data/videos.json against YouTube oEmbed.
 * - HTTP 200: `title` and `author_name` (channel) must equal the entry exactly, and `embeddable` must be true.
 * - HTTP 401 / 403: the video exists but cannot be embedded, so `embeddable` must be false.
 * - HTTP 404: the video does not exist; the entry must be dropped.
 * Any other status, network error or mismatch is a failure. Exit code 1 on any failure.
 * Runs at most 5 requests at a time, with a 10 s timeout per request.
 */
import { readFileSync } from 'node:fs';
import * as S from '../../src/domain/schema.ts';

const root = new URL('../../', import.meta.url);
const CONCURRENCY = 5;
const TIMEOUT_MS = 10_000;

interface OEmbed {
  title?: unknown;
  author_name?: unknown;
}

type Outcome = { ok: true; note: string } | { ok: false; reason: string };

function oembedUrl(id: string): string {
  return `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
}

async function check(entry: S.Video): Promise<Outcome> {
  let res: Response;
  try {
    res = await fetch(oembedUrl(entry.youtubeId), { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    return { ok: false, reason: `network error: ${(e as Error).message}` };
  }

  if (res.status === 200) {
    const body = (await res.json()) as OEmbed;
    const problems: string[] = [];
    if (body.title !== entry.title) problems.push(`title "${String(body.title)}" != entry "${entry.title}"`);
    if (body.author_name !== entry.channel) problems.push(`channel "${String(body.author_name)}" != entry "${entry.channel}"`);
    if (!entry.embeddable) problems.push('oEmbed returned 200 but entry has embeddable: false');
    if (problems.length) return { ok: false, reason: problems.join('; ') };
    return { ok: true, note: 'title, channel and embeddable match' };
  }

  if (res.status === 401 || res.status === 403) {
    if (entry.embeddable) return { ok: false, reason: `HTTP ${res.status} but entry has embeddable: true` };
    return { ok: true, note: `HTTP ${res.status}, embeddable: false confirmed (title/channel not verifiable via oEmbed)` };
  }

  if (res.status === 404) return { ok: false, reason: 'HTTP 404: video not found, drop this entry' };
  return { ok: false, reason: `unexpected HTTP ${res.status}` };
}

async function runPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i] as T);
    }
  });
  await Promise.all(workers);
  return results;
}

const path = new URL('data/videos.json', root);
const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
const parsed = S.Video.array().safeParse(raw);
if (!parsed.success) {
  for (const i of parsed.error.issues) console.error(`data/videos.json [${i.path.join('.')}]: ${i.message}`);
  process.exit(1);
}

const entries = parsed.data;
const results = await runPool(entries, CONCURRENCY, check);

let failures = 0;
results.forEach((r, i) => {
  const e = entries[i] as S.Video;
  const label = `${e.youtubeId} [${e.lang}] ${e.title}`;
  if (r.ok) {
    console.log(`ok   ${label} -- ${r.note}`);
  } else {
    failures++;
    console.error(`FAIL ${label} -- ${r.reason}`);
  }
});

console.log(`\nchecked ${entries.length} video(s), failures ${failures}`);
// Set the exit code instead of calling process.exit(): on Windows, exiting while fetch sockets are closing trips a libuv assertion.
process.exitCode = failures === 0 ? 0 : 1;
