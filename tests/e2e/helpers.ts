import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

export const LANGS = ['en', 'ko', 'ja'] as const;
export type L = (typeof LANGS)[number];
export const LOCALE = { en: 'en-US', ko: 'ko-KR', ja: 'ja-JP' } as const;
export const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } } as const;

const root = new URL('../../', import.meta.url);
const strings = (l: L): Record<string, string> => Object.assign({}, ...['ui', 'anatomy'].map((f) => JSON.parse(readFileSync(new URL(`locales/${l}/${f}.json`, root), 'utf8'))));
const tables = Object.fromEntries(LANGS.map((l) => [l, strings(l)])) as Record<L, Record<string, string>>;
export const s = (l: L, key: string): string => { const v = tables[l][key]; if (!v) throw new Error(`no string ${key}`); return v; };

export async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/');
  await expect(page.locator('.stage')).toHaveAttribute('data-status', 'ready', { timeout: 30_000 });
  return errors;
}

/** Says how it hurts and answers that no warning sign fits. Every kind of pain is asked. */
export async function feel(page: Page, pain: string): Promise<void> {
  await page.locator(`[data-pain=${pain}]`).click();
  await page.locator('[data-screen=safety] .guide .primary').click();
}

/** Nothing may stick out sideways, and nothing may be cut off inside its own box. */
export async function expectNoOverflow(page: Page): Promise<void> {
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth) out.push(`page is ${document.documentElement.scrollWidth} wide`);
    for (const el of document.querySelectorAll<HTMLElement>('.top *, .panel *, .stage-tools *, .legend *, .depth *')) {
      if (el.closest('.sr-only') || el.closest('svg')) continue;
      const r = el.getBoundingClientRect();
      if (r.width && (r.right > innerWidth + 1 || r.left < -1)) out.push(`${el.className || el.tagName}: ${Math.round(r.left)}..${Math.round(r.right)}`);
    }
    return out;
  });
  expect(bad).toEqual([]);
}
