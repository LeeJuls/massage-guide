/**
 * Fetches a file and reports real progress. `expected` is the size known at build time: servers that compress report
 * a length that does not match the bytes that arrive. No three.js here, so it can start before the viewer has loaded.
 */
export async function download(url: string, expected: number, progress: (ratio: number) => void, signal: AbortSignal): Promise<ArrayBuffer> {
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
  const total = expected || Number(res.headers.get('content-length')) || 0;
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (const reader = res.body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    if (total) progress(Math.min(1, loaded / total));
  }
  const out = new Uint8Array(loaded);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  progress(1);
  return out.buffer;
}
