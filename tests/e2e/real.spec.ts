import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Guide } from '../../src/domain/schema';
import { expectNoOverflow, feel, LANGS, LOCALE, open, s, SIZES } from './helpers';

/** The user's own example with the real model, guidance and videos. Skipped, not passed, while those files are missing. */
const root = new URL('../../', import.meta.url);
const model = existsSync(new URL('public/models/body.glb', root));
const file = new URL('data/content/lower/guides.json', root);
const guide = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Guide[]).find((g) => g.regionId === 'low-back') : undefined;
const THIGH = ['rectus-femoris', 'vastus-lateralis', 'biceps-femoris', 'semitendinosus', 'semimembranosus'];
test.skip(!model || !guide, 'waits for body.glb and the low-back guide');

test.describe('pointing at the closed body', () => {
  test.use({ locale: LOCALE.en, viewport: SIZES.desktop });
  test('the lower back is found at L3 and L4 height although no bone is visible', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: s('en', 'body.view.back'), exact: true }).click();
    await page.waitForTimeout(1300);
    const box = (await page.locator('.stage canvas').boundingBox())!;
    const x = box.x + box.width / 2;
    const tip = async (px: number, py: number) => { await page.mouse.move(px, py); await page.waitForTimeout(90); return (await page.locator('.tip[data-on=true]').textContent({ timeout: 200 }).catch(() => '')) ?? ''; };
    const seen: Record<string, number> = {};
    for (let y = box.y + box.height * 0.25; y < box.y + box.height * 0.55; y += 5) { const m = /L[1-5]/.exec(await tip(x, y)); if (m) seen[m[0]] ??= y + 3; }
    expect(Object.keys(seen)).toEqual(['L1', 'L2', 'L3', 'L4', 'L5']);
    // Beside the spine the wide back muscle lies on top; the place still means the lower back.
    expect(await tip(x + 26, seen.L3!)).toBe(s('en', 'region.low-back.name'));
    await page.mouse.click(x, seen.L4!);
    await expect(page.locator('.trail')).toContainText(s('en', 'region.low-back.name'));
    await expect(page.locator('.trail small')).toContainText('L4');
  });
});

test.describe('no method fits', () => {
  test.use({ locale: LOCALE.en, viewport: SIZES.desktop });
  test('chest and belly pain is sent to a doctor soon, never told to wait', async ({ page }) => {
    await open(page);
    for (const region of ['chest', 'abdomen']) {
      await page.locator(`.areas button:text-is("${s('en', `region.${region}.name`)}")`).click();
      await feel(page, 'sharp');
      await expect(page.locator('.guide-body')).toContainText(s('en', 'plan.none.soon'));
      await expect(page.locator('.guide-body')).not.toContainText('few days');
      await page.locator('.trail button').first().click();
    }
  });
});

for (const [size, viewport] of Object.entries(SIZES)) test.describe(`numbers on the body, ${size}`, () => {
  test.use({ locale: LOCALE.en, viewport, contextOptions: { reducedMotion: 'reduce' } });
  test('never overlap each other or the controls, for any area', async ({ page }) => {
    test.setTimeout(90_000);
    await open(page);
    const areas = page.locator('.areas button');
    const bad: string[] = [];
    for (let i = 0, n = await areas.count(); i < n; i++) {
      await areas.nth(i).click();
      await feel(page, 'ache');
      await expect(page.locator('.guide h1')).toBeFocused();
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
      bad.push(...await page.evaluate(() => {
        const name = document.querySelector('.trail span')!.textContent;
        const c = document.querySelector('.stage-tools')!.getBoundingClientRect();
        const m = [...document.querySelectorAll('.body-mark:not([hidden]) .mark')].map((e) => e.getBoundingClientRect());
        return m.flatMap((a, k) => [
          ...(a.right > c.left && a.left < c.right && a.bottom > c.top && a.top < c.bottom ? [`${name}: under the controls`] : []),
          ...m.slice(k + 1).filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < a.width).map(() => `${name}: overlap`),
        ]);
      }));
      await page.locator('.trail button').first().click();
    }
    expect(bad).toEqual([]);
  });
});

for (const lang of LANGS) for (const [size, viewport] of Object.entries(SIZES)) {
  test.describe(`${lang} ${size}`, () => {
    test.use({ locale: LOCALE[lang], viewport });
    test('L4, dull ache: the thigh is offered as a connected area with a method', async ({ page }) => {
      const errors = await open(page);
      await page.getByLabel(s(lang, 'pick.search')).fill('L4');
      await page.keyboard.press('Enter');
      await feel(page, 'ache');
      const plan = guide!.targets.filter((t) => t.painTypes.includes('ache'));
      // Every method keeps its grade. Methods for one area stand together under one number.
      await expect(page.locator('.plan button')).toHaveCount(plan.length);
      for (const t of plan) await expect(page.locator(`.plan [data-muscle=${t.muscleId}] .evidence-mark`)).toHaveText(s(lang, `grade.${t.grade}.label`));
      expect(await page.locator('.plan > li').count()).toBeLessThan(plan.length);
      await expect(page.locator('.body-mark')).toHaveCount(await page.locator('.plan > li').count());
      const thigh = plan.find((t) => t.role === 'connected' && THIGH.includes(t.muscleId));
      expect(thigh).toBeDefined();
      await expectNoOverflow(page);
      await page.locator(`.plan [data-muscle=${thigh!.muscleId}]`).click();
      expect(await page.locator('.steps li').count()).toBeGreaterThan(1);
      await expect(page.locator('.evidence')).toContainText(s(lang, `grade.${thigh!.grade}.text`));
      await expect(page.locator('.videos .video-face').first()).toBeVisible();
      await expectNoOverflow(page);
      expect(errors).toEqual([]);
    });
  });
}

for (const [lang, query, region] of [['ko', '어깨뼈', 'shoulder-back'], ['en', 'hamstrings', 'thigh-back'], ['ja', '腰椎3番', 'low-back']] as const) {
  test.describe(`search by a common name, ${lang}`, () => {
    test.use({ locale: LOCALE[lang] });
    test(query, async ({ page }) => {
      await open(page);
      await page.getByLabel(s(lang, 'pick.search')).fill(query);
      await expect(page.locator('.results li').first()).toBeVisible();
      await page.keyboard.press('Enter');
      await expect(page.locator('main, body').first()).toContainText(s(lang, `region.${region}.name`));
      await expect(page.locator('.pains button')).toHaveCount(4);
    });
  });
}
