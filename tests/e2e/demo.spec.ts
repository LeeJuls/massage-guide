import { expect, test, type Page } from '@playwright/test';
import { expectNoOverflow, feel, LOCALE, open, s, SIZES, type L } from './helpers';

/** The hands on the body, with the real model and methods. */
async function openMethod(page: Page, l: L, region: string, muscle: string): Promise<void> {
  await page.locator('.search input, input:not([type=radio])').first().fill(s(l, `region.${region}.name`));
  await page.keyboard.press('Enter');
  await feel(page, 'ache');
  await page.locator(`.plan [data-muscle=${muscle}]`).click();
}
const picture = (page: Page) => page.locator('.stage canvas').screenshot();
/** Whether the picture visibly changes. The browser itself wobbles single colour values by one step, so equal bytes would be too strict. */
async function moves(page: Page): Promise<boolean> {
  const a = await picture(page);
  await page.waitForTimeout(350);
  const shots = [a, await picture(page)].map((x) => x.toString('base64'));
  const changed = await page.evaluate(async (list) => {
    const [one, two] = await Promise.all(list.map(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width; canvas.height = image.height;
      const g = canvas.getContext('2d')!;
      g.drawImage(image, 0, 0);
      return g.getImageData(0, 0, image.width, image.height).data;
    }));
    let n = 0;
    for (let i = 0; i < one!.length; i++) if (Math.abs(one![i]! - two![i]!) > 8) n++;
    return n;
  }, shots);
  return changed > 60;
}
/** A stretch is held for some seconds in between, so its next movement is waited for. */
const setsOff = (page: Page) => expect.poll(() => moves(page), { timeout: 12_000 }).toBe(true);
/** The camera may still be on its way, so stillness is waited for. */
const comesToRest = (page: Page) => expect.poll(() => moves(page), { timeout: 12_000 }).toBe(false);

test.describe('desktop', () => {
  test.use({ locale: LOCALE.ko, viewport: SIZES.desktop });
  test('a hand kneads, presses and taps, and the step it shows is marked', async ({ page }) => {
    const errors = await open(page);
    await openMethod(page, 'ko', 'shoulder-top', 'trapezius-upper');
    const bar = page.locator('.demo-bar');
    await expect(bar).toContainText(s('ko', 'demo.move.knead'));
    await expect(page.locator('.steps li[data-now=true]')).toHaveCount(3);
    await page.waitForTimeout(1500);
    expect(await moves(page)).toBe(true);
    await page.locator('.show-move', { hasText: s('ko', 'demo.move.tap') }).click();
    await expect(bar).toContainText(s('ko', 'demo.move.tap'));
    await expect(page.locator('.steps li[data-now=true]')).toHaveCount(1);
    await bar.getByRole('button', { name: s('ko', 'demo.pause') }).click();
    await comesToRest(page);
    await bar.getByRole('button', { name: s('ko', 'demo.play') }).click();
    expect(await moves(page)).toBe(true);
    expect(errors).toEqual([]);
  });
  test('the next movement follows by itself until one is chosen', async ({ page }) => {
    await open(page);
    await openMethod(page, 'ko', 'shoulder-top', 'trapezius-upper');
    await expect(page.locator('.demo-bar')).toContainText(s('ko', 'demo.move.press'), { timeout: 14_000 });
  });
  test('the body itself performs a stretch, and stands again when the method closes', async ({ page }) => {
    const errors = await open(page);
    await openMethod(page, 'ko', 'shoulder-top', 'levator-scapulae');
    const bar = page.locator('.demo-bar');
    await expect(bar).toContainText(s('ko', 'demo.move.turn'));
    await expect(page.locator('.demo-note')).toHaveText(s('ko', 'demo.captionBody'));
    await expect(page.locator('.show-move')).toHaveCount(3);
    // The camera has arrived by then, so what still moves is the body.
    await page.waitForTimeout(1600);
    await setsOff(page);
    await page.locator('.show-move', { hasText: s('ko', 'demo.move.stretch') }).click();
    await expect(page.locator('.steps li[data-now=true]')).toHaveCount(2);
    await bar.getByRole('button', { name: s('ko', 'demo.pause') }).click();
    await comesToRest(page);
    // A click on the moved body must not pick a place on the resting one.
    await page.locator('.stage canvas').click({ position: { x: 300, y: 300 } });
    await expect(page.locator('.method')).toBeVisible();
    await expect(page.locator('.restart-here')).toHaveCount(0);
    await page.locator('.back').click();
    await expect(bar).toHaveCount(0);
    await comesToRest(page);
    await page.locator('.plan [data-muscle=trapezius-upper]').click();
    await expect(bar).toContainText(s('ko', 'demo.move.knead'));
    expect(errors).toEqual([]);
  });
  test('without the arm the written method still works and says so', async ({ page }) => {
    await page.route('**/hand.glb', (r) => r.abort());
    await page.goto('/');
    await expect(page.locator('.stage')).toHaveAttribute('data-status', 'ready', { timeout: 30_000 });
    await openMethod(page, 'ko', 'shoulder-top', 'trapezius-upper');
    await expect(page.locator('.demo-bar')).toHaveText(s('ko', 'demo.failed'));
    await expect(page.locator('.steps li')).toHaveCount(6);
  });
});

test.describe('less motion', () => {
  test.use({ locale: LOCALE.en, viewport: SIZES.desktop, contextOptions: { reducedMotion: 'reduce' } });
  test('starts as a still picture and plays on request', async ({ page }) => {
    await open(page);
    await openMethod(page, 'en', 'knee', 'vastus-lateralis');
    await comesToRest(page);
    await page.locator('.demo-bar button').click();
    expect(await moves(page)).toBe(true);
  });
});

test.describe('phone', () => {
  test.use({ locale: LOCALE.ja, viewport: SIZES.phone });
  test('the movement and its name fit beside the controls', async ({ page }) => {
    await open(page);
    await openMethod(page, 'ja', 'knee', 'vastus-lateralis');
    for (const move of ['stroke', 'glide', 'knead', 'lean', 'tap']) {
      await page.locator('.show-move', { hasText: s('ja', `demo.move.${move}`) }).click();
      await expect(page.locator('.demo-bar')).toContainText(s('ja', `demo.move.${move}`));
      const [bar, tools] = [await page.locator('.demo-bar').boundingBox(), await page.locator('.stage-tools').boundingBox()];
      expect(bar!.x + bar!.width).toBeLessThanOrEqual(tools!.x);
    }
    await expectNoOverflow(page);
  });
  test('an exercise for the low back can be watched as well', async ({ page }) => {
    await open(page);
    await openMethod(page, 'ja', 'low-back', 'lumbar-multifidus');
    await expect(page.locator('.demo-bar')).toContainText(s('ja', 'demo.move.tilt'));
    // The camera has arrived by then, so what still moves is the body.
    await page.waitForTimeout(1600);
    await setsOff(page);
    await expectNoOverflow(page);
  });
});
