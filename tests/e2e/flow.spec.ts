import { expect, test } from '@playwright/test';
import { expectNoOverflow, LANGS, LOCALE, open, s, SIZES } from './helpers';

for (const lang of LANGS) for (const [size, viewport] of Object.entries(SIZES)) {
  test.describe(`${lang} ${size}`, () => {
    test.use({ locale: LOCALE[lang], viewport });

    test('L3, dull ache, connected thigh, method, timer', async ({ page }) => {
      const errors = await open(page);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(s(lang, 'pick.title'));
      await expect(page.locator('.disclaimer')).toHaveText(s(lang, 'app.disclaimer'));
      await expectNoOverflow(page);

      await page.getByLabel(s(lang, 'pick.search')).fill('L3');
      await page.keyboard.press('Enter');
      await expect(page.locator('.trail')).toContainText('L3');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(s(lang, 'pain.title'));
      await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
      await expect(page.locator('.pains button')).toHaveCount(4);
      await expect(page.locator('.body-mark')).toHaveCount(0);
      await expectNoOverflow(page);

      await page.locator('[data-pain=ache]').click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(s(lang, 'safety.title'));
      await expect(page.locator('.plan, .video, .body-mark')).toHaveCount(0);
      await expectNoOverflow(page);
      await page.getByRole('button', { name: s(lang, 'safety.none') }).click();
      const steps = page.locator('.plan > li');
      await expect(steps).toHaveCount(4);
      const thigh = steps.nth(2);
      await expect(thigh).toContainText(s(lang, 'region.thigh-front.name'));
      await expect(thigh).toContainText(s(lang, 'role.connected'));
      // Every step says how good the evidence is, in words that are read aloud with it and return in the method.
      await expect(steps.locator('.evidence-mark')).toHaveCount(4);
      await expect(thigh.getByRole('button')).toHaveAccessibleName(new RegExp(s(lang, 'grade.limited.label')));
      await expect(page.locator('.body-mark')).toHaveCount(4);
      await expect(page.locator('.link-line')).toHaveCount(3);
      await expect(page.locator('.legend li')).toHaveCount(2);
      await expectNoOverflow(page);

      await thigh.getByRole('button').click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(s(lang, 'region.thigh-front.name'));
      await expect(page.locator('.steps li')).toHaveCount(3);
      await expect(page.locator('.evidence .evidence-mark')).toHaveText(s(lang, 'grade.limited.label'));
      await expect(page.locator('.evidence')).toContainText(s(lang, 'grade.limited.text'));
      await expect(page.locator('.sources a').first()).toHaveAttribute('href', /^https:/);
      await expectNoOverflow(page);

      // Videos: this muscle in this language comes first, and nothing is loaded from YouTube yet.
      await expect(page.locator('.videos .video-title').first()).toHaveText(`[FAKE ${lang}] video ${lang}-fixture2`);
      await expect(page.locator('iframe')).toHaveCount(0);

      const timer = page.locator('.timer');
      await timer.getByRole('button', { name: s(lang, 'timer.start') }).click();
      await expect(timer.getByRole('timer')).not.toHaveText('0:10');
      await timer.getByRole('button', { name: s(lang, 'timer.pause') }).click();
      const paused = await timer.getByRole('timer').textContent();
      await page.waitForTimeout(1200);
      await expect(timer.getByRole('timer')).toHaveText(paused!);

      await page.getByRole('button', { name: s(lang, 'method.previous') }).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(s(lang, 'region.hip-front.name'));
      expect(errors).toEqual([]);
    });
  });
}
