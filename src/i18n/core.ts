import type { Lang } from '../domain/schema';

export type Vars = Record<string, string | number>;
export type Table = Readonly<Record<string, string>>;
export type Translate = (key: string, vars?: Vars) => string;

/** Fills `{name}` slots. A missing key is reported and shown as readable words, never as a raw key. */
export function translate(table: Table, key: string, vars?: Vars): string {
  const text = table[key];
  if (text === undefined) {
    if (import.meta.env.DEV) console.warn(`[i18n] missing string "${key}"`);
    const parts = key.split('.');
    const tail = parts.length > 2 && /^(name|plain|text)$/.test(parts.at(-1)!) ? parts.at(-2)! : parts.at(-1)!;
    return tail.replace(/-/g, ' ');
  }
  return vars ? text.replace(/\{(\w+)\}/g, (slot, name: string) => (name in vars ? String(vars[name]) : slot)) : text;
}

/** First supported language in the browser's own order of preference, else English, else whatever exists. */
export function pickLang(available: readonly Lang[], preferred: readonly string[], saved?: string | null): Lang {
  const known = (code: string) => available.find((l) => l === code.toLowerCase().split('-')[0]);
  return (saved ? known(saved) : undefined) ?? preferred.map(known).find(Boolean) ?? known('en') ?? available[0]!;
}
