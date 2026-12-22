import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Guide } from '../../src/domain/schema';
import { expectNoOverflow, LANGS, LOCALE, open, s, SIZES } from './helpers';

/** The user's own example with the real model, guidance and videos. Skipped, not passed, while those files are missing. */
const root = new URL('../../', import.meta.url);
const model = existsSync(new URL('public/models/body.glb', root));
const file = new URL('data/content/lower/guides.json', root);
const guide = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Guide[]).find((g) => g.regionId === 'low-back') : undefined;
const THIGH = ['rectus-femoris', 'vastus-lateralis', 'biceps-femoris', 'semitendinosus', 'semimembranosus'];
test.skip(!model || !guide, 'waits for body.glb and the low-back guide');

for (const lang of LANGS) for (const [size, viewport] of Object.entries(SIZES)) {
  test.describe(`${lang} ${size}`, () => {
    test.use({ locale: LOCALE[lang], viewport });
    test('L4, dull ache: the thigh is offered as a connected muscle with a method', async ({ page }) => {
      const errors = await open(page);
      await page.getByLabel(s(lang, 'pick.search')).fill('L4');
      await page.keyboard.press('Enter');
      await page.locator('[data-pain=ache]').click();
      const plan = guide!.targets.filter((t) => t.painTypes.includes('ache'));
      await expect(page.locator('.plan > li')).toHaveCount(plan.length);
      await expect(page.locator('.body-mark')).toHaveCount(plan.length);
      const thigh = plan.find((t) => t.role === 'connected' && THIGH.includes(t.muscleId));
      expect(thigh).toBeDefined();
      await expectNoOverflow(page);
      await page.locator(`.plan [data-muscle=${thigh!.muscleId}]`).click();
      expect(await page.locator('.steps li').count()).toBeGreaterThan(1);
      await expect(page.locator('.evidence')).toContainText(s(lang, `grade.${thigh!.grade}`));
      await expect(page.locator('.videos .video-face').first()).toBeVisible();
      await expectNoOverflow(page);
      expect(errors).toEqual([]);
    });
  });
}
