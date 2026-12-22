import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { boneById } from '../../src/domain/content';
import { GRADES, LANGS, MECHANISMS, PAIN_TYPES, Source, Technique, Video } from '../../src/domain/schema';
import { PAIN_ORDER } from '../../src/domain/plan';
import { pickLang, translate } from '../../src/i18n/core';
import { boneName } from '../../src/ui/names';

const root = new URL('../../', import.meta.url);
const table = (lang: string): Record<string, string> => JSON.parse(readFileSync(new URL(`locales/${lang}/ui.json`, root), 'utf8'));

describe('translate', () => {
  it('fills slots and leaves unknown ones visible', () => expect(translate({ a: '{n} of {m}' }, 'a', { n: 2 })).toBe('2 of {m}'));
  it('turns a missing key into readable words and reports it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(translate({}, 'region.low-back.name')).toBe('low back');
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});

describe('pickLang', () => {
  it('follows the browser order, ignoring the country', () => expect(pickLang(LANGS, ['fr-FR', 'ja-JP', 'en-US'])).toBe('ja'));
  it('prefers a remembered choice', () => expect(pickLang(LANGS, ['ja'], 'ko')).toBe('ko'));
  it('ignores a broken remembered choice', () => expect(pickLang(LANGS, ['ko-KR'], 'xx')).toBe('ko'));
  it('falls back to English', () => expect(pickLang(LANGS, ['fr'])).toBe('en'));
});

describe.each(LANGS)('ui.json %s', (lang) => {
  const s = table(lang);
  it('names every value that data can hold', () => {
    const need = [
      ...PAIN_TYPES.flatMap((p) => [`pain.${p}`, `pain.${p}.hint`]), ...GRADES.flatMap((g) => [`grade.${g}.label`, `grade.${g}.text`]), ...MECHANISMS.map((m) => `mechanism.${m}`),
      ...Technique.shape.kind.options.map((k) => `kind.${k}`), ...Technique.shape.tool.options.map((k) => `tool.${k}`), ...Technique.shape.posture.options.map((k) => `posture.${k}`),
      ...Source.shape.type.options.map((k) => `source.${k}`), ...Video.shape.publisherType.options.map((k) => `publisher.${k}`),
    ];
    expect(need.filter((k) => !s[k])).toEqual([]);
  });
  it('names every bone', () => {
    const missing: string[] = [];
    const t = (k: string, v?: Record<string, string | number>) => { if (!s[k]) missing.push(k); return translate(s, k, v); };
    expect(boneName(t, 'vertebra-l3')).toContain('L3');
    expect(boneName(t, 'atlas-c1')).toContain('C1');
    for (const id of boneById.keys()) boneName(t, id);
    expect(missing).toEqual([]);
  });
  it('has every fixed key that the source code asks for', () => {
    const src = readdirSync(new URL('src/', root), { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(new URL(`src/${f.replaceAll('\\', '/')}`, root), 'utf8')).join('\n');
    const keys = [...src.matchAll(/\bt\('([\w.-]+)'/g)].map((m) => m[1]!);
    expect(keys.length).toBeGreaterThan(50);
    expect([...new Set(keys)].filter((k) => !s[k])).toEqual([]);
  });
  if (lang !== 'en') it('has no em dash', () => expect(Object.values(s).filter((v) => v.includes('—'))).toEqual([]));
});

it('shows every pain type once', () => expect([...PAIN_ORDER].sort()).toEqual([...PAIN_TYPES].sort()));
